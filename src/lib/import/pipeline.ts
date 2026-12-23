import "server-only";
import { db } from "@/lib/db";
import { AMAZON_LINKS, FLIPKART_MARKETPLACE, isFlipkartHost } from "@/lib/flipkart/url";
import { runFlipkartImport } from "@/lib/flipkart/import";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { AmazonUrlError, buildAffiliateUrl, parseAmazonInput, resolveShortUrl } from "@/lib/amazon/url";
import { getMarketplace, MARKETPLACES } from "@/lib/amazon/marketplaces";
import { CreatorsApiError, getCreatorsConfig, getItems, missingConfig } from "@/lib/amazon/creators-api";
import { mapCreatorsItem } from "@/lib/amazon/mapper";
import { applyApiData, suggestCategoryId } from "@/lib/amazon/sync";
import { aiConfigured, AIError } from "@/lib/ai/client";
import { applyGeneratedContent, generateProductContent } from "@/lib/ai/product-content";
import { productSlugBase, uniqueSlug } from "@/lib/slug";
import { productSlugExists, refreshCompleteness, runProductSeo, setProductStatus, publishBlockers } from "@/lib/products/service";
import { updateInternalLinks } from "@/lib/seo/related";
import { autoFillDetails, type DetailsSource } from "@/lib/import/auto-details";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import { initialStages, type StageKey, type StageState, type StageStatus } from "@/lib/import/stages";
import type { ImportJob, Prisma } from "@prisma/client";

export type ManualDetails = {
  title?: string;
  brand?: string;
  description?: string;
  features?: string[];
  categoryId?: string;
  imageUrl?: string;
  imageAlt?: string;
  /** Extra image URLs (from the Amazon scraper); the first is the main image. */
  images?: string[];
  /** Specifications (from the Amazon scraper), saved unverified. */
  specs?: { name: string; value: string }[];
  /** Set by the AI Bulk Scraper: find the details, write the content and fix the SEO without an editor. */
  auto?: { research?: boolean; source?: DetailsSource };
};

/** Adds manual/scraped images and specs to a product that has none yet. */
async function applyManualMedia(productId: string, manual: ManualDetails | undefined) {
  if (!manual) return;
  const images = [...new Set([...(manual.images ?? []), ...(manual.imageUrl ? [manual.imageUrl] : [])])].filter((u) => u.startsWith("https://"));
  if (images.length && !(await db.productImage.count({ where: { productId } }))) {
    await db.productImage.createMany({
      data: images.slice(0, 10).map((url, i) => ({
        productId,
        url,
        alt: manual.imageAlt || manual.title || null,
        source: "MANUAL_URL" as const,
        position: i,
        isPrimary: i === 0,
      })),
    });
  }
  const specs = (manual.specs ?? []).filter((s) => s.name.trim() && s.value.trim());
  if (specs.length && !(await db.productSpecification.count({ where: { productId } }))) {
    const seen = new Set<string>();
    await db.productSpecification.createMany({
      data: specs
        .filter((s) => !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()))
        .slice(0, 40)
        .map((s, i) => ({ productId, name: s.name.trim(), value: s.value.trim(), source: "MANUAL" as const, verified: false, position: i })),
    });
  }
}

/** Errors that should be retried later (network, rate limit, transient AI). */
export class RetryableError extends Error {
  constructor(message: string, public delaySeconds = 60) {
    super(message);
  }
}

export class StageTracker {
  stages: StageState[];
  warnings: string[] = [];
  constructor(private job: ImportJob) {
    this.stages = (job.stages as unknown as StageState[]) ?? initialStages();
  }
  async set(key: StageKey, status: StageStatus, message?: string) {
    this.stages = this.stages.map((s) => (s.key === key ? { ...s, status, message, at: new Date().toISOString() } : s));
    if (status === "warning" && message) this.warnings.push(message);
    await db.importJob.update({
      where: { id: this.job.id },
      data: {
        stages: this.stages as unknown as Prisma.InputJsonValue,
        currentStage: key,
        warnings: this.warnings,
      },
    });
  }
}

/**
 * Runs one import job through all stages. Throws RetryableError for
 * transient failures; other errors fail the job.
 */
export async function runImportJob(job: ImportJob): Promise<{ status: "COMPLETED" | "PARTIAL"; productId: string }> {
  const t = new StageTracker(job);
  let manual = (job.manualData ?? undefined) as ManualDetails | undefined;
  const meta = await db.importJob.findUniqueOrThrow({ where: { id: job.id }, select: { input: true } });
  const amazonSettings = await getSettings("amazon");
  const publishing = await getSettings("publishing");

  // Flipkart links have their own importer (Flipkart Affiliate API).
  if (job.marketplace === FLIPKART_MARKETPLACE || isFlipkartHost(meta.input)) return runFlipkartImport(job, t, meta.input, manual);

  // 1. Validate URL
  await t.set("validate", "running");
  let parsed;
  try {
    parsed = parseAmazonInput(meta.input);
  } catch (e) {
    await t.set("validate", "failed", (e as Error).message);
    throw e;
  }
  await t.set("validate", "done", parsed.kind === "asin" ? "ASIN entered directly" : parsed.kind === "short-url" ? "Amazon short link" : "Amazon product URL");

  // 2. Extract ASIN (resolving short links safely)
  await t.set("asin", "running");
  let asin: string;
  let marketplace = getMarketplace(amazonSettings.marketplace);
  let submittedUrl: string | null = null;
  let submittedTag: string | null = null;
  if (parsed.kind === "asin") {
    asin = parsed.asin;
  } else if (parsed.kind === "product-url") {
    asin = parsed.asin;
    marketplace = parsed.marketplace;
    submittedUrl = parsed.url.toString();
    submittedTag = parsed.trackingTag;
  } else {
    try {
      const resolved = await resolveShortUrl(parsed.url);
      const again = parseAmazonInput(resolved.toString());
      if (again.kind !== "product-url") throw new AmazonUrlError("Short link did not lead to a product.", "NO_ASIN");
      asin = again.asin;
      marketplace = again.marketplace;
      // Keep the short link itself as the affiliate URL: it is what carries attribution.
      submittedUrl = parsed.url.toString();
      submittedTag = again.trackingTag;
    } catch (e) {
      await t.set("asin", "failed", (e as Error).message);
      if (e instanceof AmazonUrlError && e.code === "RESOLVE_FAILED") throw new RetryableError((e as Error).message, 120);
      throw e;
    }
  }
  await db.importJob.update({ where: { id: job.id }, data: { asin, marketplace: marketplace.code } });
  await t.set("asin", "done", `${asin} · ${marketplace.name}`);

  // 3. Duplicate check
  await t.set("duplicate", "running");
  let product = await db.product.findUnique({ where: { asin_marketplace: { asin, marketplace: marketplace.code } } });
  const isExisting = !!product;
  if (product && !job.productId) {
    await t.set("duplicate", "warning", "This product already exists; refreshing its data instead of creating a duplicate.");
  } else {
    await t.set("duplicate", "done", product ? "Updating existing product" : "New product");
  }

  // AI Bulk Scraper: find the details first, so the product is created from them. Skipped when the
  // Amazon API is connected (step 4 gets better data) and on retries (the details are already saved).
  const cfg = await getCreatorsConfig();
  const missing = missingConfig(cfg);
  let autoNote: string | null = null;
  if (manual?.auto && !manual.auto.source && missing.length) {
    await t.set("api", "running");
    const filled = await autoFillDetails(asin, marketplace, manual);
    manual = filled.manual;
    autoNote = filled.note;
    await db.importJob.update({ where: { id: job.id }, data: { manualData: manual as Prisma.InputJsonValue } });
  }

  if (!product) {
    const baseTitle = manual?.title?.trim() || `Amazon product ${asin}`;
    const slug = await uniqueSlug(productSlugBase(baseTitle, manual?.brand), (s) => productSlugExists(s), `product-${asin.toLowerCase()}`);
    product = await db.product.create({
      data: {
        asin,
        marketplace: marketplace.code,
        slug,
        title: baseTitle,
        brand: manual?.brand || null,
        shortDescription: manual?.description || null,
        sourceFeatures: manual?.features ?? [],
        primaryCategoryId: manual?.categoryId || null,
        status: "DRAFT",
        dataSource: "MANUAL",
        language: (await getSettings("ai")).language,
      },
    });
    if (manual?.categoryId) {
      await db.productCategory.create({ data: { productId: product.id, categoryId: manual.categoryId } }).catch(() => undefined);
    }
  }
  await applyManualMedia(product.id, manual);
  await db.importJob.update({ where: { id: job.id }, data: { productId: product.id } });

  // Affiliate link: keep the submitted link exactly as given (never rewrite tags).
  const existingLinks = await db.affiliateLink.findMany({ where: { productId: product.id, ...AMAZON_LINKS } });
  if (submittedUrl && !existingLinks.some((l) => l.url === submittedUrl)) {
    await db.affiliateLink.create({
      data: {
        productId: product.id,
        asin,
        marketplace: marketplace.code,
        url: submittedUrl,
        trackingTag: submittedTag,
        isPrimary: existingLinks.length === 0,
        status: submittedTag || parsed.kind === "short-url" ? "ACTIVE" : "MISSING_TAG",
        statusNote: submittedTag || parsed.kind === "short-url" ? null : "Submitted URL has no ?tag= parameter.",
        lastCheckedAt: new Date(),
      },
    });
    if (!submittedTag && parsed.kind !== "short-url") {
      t.warnings.push("The submitted URL has no affiliate tag.");
      if (amazonSettings.partnerTag) {
        await db.affiliateLink.updateMany({ where: { productId: product.id, url: submittedUrl }, data: { isPrimary: false } });
        await db.affiliateLink.create({
          data: {
            productId: product.id,
            asin,
            marketplace: marketplace.code,
            url: buildAffiliateUrl(marketplace, asin, amazonSettings.partnerTag),
            trackingTag: amazonSettings.partnerTag,
            isPrimary: true,
            status: "ACTIVE",
            statusNote: "Created with your configured tracking ID because the submitted link had none.",
            lastCheckedAt: new Date(),
          },
        });
      }
    }
  } else if (!submittedUrl && existingLinks.length === 0 && amazonSettings.partnerTag) {
    await db.affiliateLink.create({
      data: {
        productId: product.id,
        asin,
        marketplace: marketplace.code,
        url: buildAffiliateUrl(marketplace, asin, amazonSettings.partnerTag),
        trackingTag: amazonSettings.partnerTag,
        isPrimary: true,
        status: "ACTIVE",
        lastCheckedAt: new Date(),
      },
    });
  }

  // 4. Amazon API retrieval
  await t.set("api", "running");
  if (missing.length && manual?.auto) {
    const src = manual.auto.source;
    await t.set("api", src === "amazon" ? "done" : "warning", autoNote ?? `Details already collected (${src}).`);
  } else if (missing.length) {
    await t.set("api", "skipped", `Creators API not configured (${missing.join(", ")}). Product saved for manual completion.`);
  } else {
    try {
      const res = await getItems([asin], { config: cfg, language: product.language === "hi" ? "hi" : "en" });
      const item = res.items.find((i) => i.asin === asin);
      if (!item) {
        const err = res.errors[0];
        await t.set("api", "warning", `Amazon returned no data for ${asin}${err ? `: ${err.message}` : ""}. Complete the product manually.`);
      } else {
        const mapped = mapCreatorsItem(item);
        if (mapped.isAdult) {
          await t.set("api", "warning", "Amazon marks this as an adult product. Review before publishing.");
        }
        await applyApiData(product.id, mapped, item);
        if (!product.primaryCategoryId) {
          const catId = await suggestCategoryId({ browseNodes: mapped.browseNodes, text: `${mapped.title ?? ""} ${mapped.features.join(" ")}` });
          if (catId) {
            await db.product.update({ where: { id: product.id }, data: { primaryCategoryId: catId } });
            await db.productCategory.upsert({
              where: { productId_categoryId: { productId: product.id, categoryId: catId } },
              create: { productId: product.id, categoryId: catId },
              update: {},
            });
          }
        }
        if (!isExisting || product.title.startsWith("Amazon product ")) {
          // Temporary title until AI writes the editorial one.
          if (mapped.title) await db.product.update({ where: { id: product.id }, data: { title: mapped.title.slice(0, 200) } });
        }
        await t.set("api", "done", `Retrieved: ${mapped.specs.length} specs, ${mapped.images.length} images${mapped.offer?.display ? ", price" : ", no offer data"}.`);
      }
    } catch (e) {
      if (e instanceof CreatorsApiError) {
        if (e.retryable && job.attempts < job.maxAttempts) {
          await t.set("api", "failed", `${e.message} Will retry.`);
          throw new RetryableError(e.message, e.retryAfterSeconds ?? 120);
        }
        await t.set("api", "warning", `${e.message} Product saved for manual completion.`);
      } else throw e;
    }
  }

  // 5. Data validation
  await t.set("data", "running");
  const missingNow = await refreshCompleteness(product.id);
  const factsMissing = missingNow.filter((m) => m !== "overview" && m !== "shortDescription");
  await t.set(
    "data",
    factsMissing.length ? "warning" : "done",
    factsMissing.length ? `Missing: ${factsMissing.join(", ")}` : "Required product facts present",
  );

  // 6. AI content
  await t.set("ai", "running");
  const aiSettings = await getSettings("ai");
  if (!(await aiConfigured())) {
    await t.set("ai", "skipped", "AI not configured (add an API key in AI Settings).");
  } else if (!aiSettings.autoGenerateOnImport && !manual?.auto) {
    await t.set("ai", "skipped", "Automatic generation is turned off in AI Settings.");
  } else {
    try {
      const gen = await generateProductContent(product.id, "all");
      await applyGeneratedContent(product.id, gen.values);
      // Refresh slug from the editorial title for brand-new products.
      if (!isExisting && gen.values.title) {
        const fresh = await db.product.findUniqueOrThrow({ where: { id: product.id } });
        const slug = await uniqueSlug(productSlugBase(gen.values.title, fresh.brand), (s) => productSlugExists(s, product!.id), fresh.slug);
        await db.product.update({ where: { id: product.id }, data: { slug } });
      }
      await db.aIContentJob.create({
        data: {
          kind: "product_full",
          status: "COMPLETED",
          productId: product.id,
          provider: aiSettings.provider,
          model: gen.model,
          language: aiSettings.language,
          promptTokens: gen.usage.prompt,
          completionTokens: gen.usage.completion,
          validation: { warnings: gen.warnings },
          finishedAt: new Date(),
        },
      });
      await t.set("ai", gen.warnings.length ? "warning" : "done", gen.warnings.length ? gen.warnings.join(" ") : `Generated with ${gen.model}`);
    } catch (e) {
      await db.aIContentJob.create({
        data: { kind: "product_full", status: "FAILED", productId: product.id, error: (e as Error).message, finishedAt: new Date() },
      });
      if (e instanceof AIError && e.retryable && job.attempts < job.maxAttempts) {
        await t.set("ai", "failed", `${e.message} Will retry.`);
        throw new RetryableError(e.message, 90);
      }
      await t.set("ai", "warning", (e as Error).message);
    }
  }

  // 7. SEO generation (metadata defaults from content, canonical is derived from slug)
  await t.set("seo", "running");
  const p2 = await db.product.findUniqueOrThrow({ where: { id: product.id }, include: { seo: true } });
  if (!p2.seo?.metaTitle || !p2.seo?.metaDescription) {
    const title = p2.title.length > 60 ? p2.title.slice(0, 57).replace(/\s+\S*$/, "") : p2.title;
    const desc = p2.shortDescription?.slice(0, 158) ?? null;
    await db.productSeo.upsert({
      where: { productId: product.id },
      create: { productId: product.id, metaTitle: title, metaDescription: desc, ogTitle: title, ogDescription: desc },
      update: { metaTitle: p2.seo?.metaTitle || title, metaDescription: p2.seo?.metaDescription || desc },
    });
  }
  const fixed = manual?.auto ? (await applySeoFixes(product.id)).changes : [];
  await t.set("seo", "done", `Metadata, canonical URL and social tags prepared${fixed.length ? `. Fixed: ${fixed.join("; ")}` : ""}`);

  // 8. Internal linking (relations computed for published products; drafts get candidates on publish)
  await t.set("links", "running");
  const related = p2.status === "PUBLISHED" ? await updateInternalLinks(product.id) : [];
  await t.set("links", p2.status === "PUBLISHED" ? "done" : "skipped", p2.status === "PUBLISHED" ? `${related.length} related products linked` : "Runs when the product is published");

  // 9. SEO validation
  await t.set("seoCheck", "running");
  await refreshCompleteness(product.id);
  const report = await runProductSeo(product.id);
  const errors = report.issues.filter((i) => i.severity === "error");
  await t.set("seoCheck", errors.length ? "warning" : "done", `Score ${report.score}/100${errors.length ? ` · ${errors.length} issue(s)` : ""}`);

  // 10. Draft or publish
  await t.set("publish", "running");
  const final = await db.product.findUniqueOrThrow({ where: { id: product.id } });
  // The AI Bulk Scraper collects the details itself, so its products do not need the Amazon API data.
  const stillMissing = manual?.auto ? final.missingFields.filter((f) => f !== "amazonApiData") : final.missingFields;
  const complete = stillMissing.length === 0;
  if (job.publishMode === "PUBLISH") {
    if (!complete) {
      await t.set("publish", "warning", `Not published: product data is incomplete (${stillMissing.join(", ")}). Saved as draft for review.`);
    } else if (manual?.auto?.source && manual.auto.source !== "amazon") {
      await t.set("publish", "warning", "Saved as draft: the Amazon page could not be read, so check the details before publishing.");
    } else {
      const blockers = await publishBlockers(product.id);
      if (blockers.length) {
        await t.set("publish", "warning", `Saved as draft: ${blockers.join(" ")}`);
      } else {
        await setProductStatus([product.id], "PUBLISHED", job.createdById, { skipAudit: true });
        await t.set("publish", "done", "Published");
      }
    }
  } else {
    if (final.status !== "PUBLISHED") {
      await db.product.update({ where: { id: product.id }, data: { status: publishing.defaultImportMode === "DRAFT" ? "DRAFT" : "REVIEW" } });
    }
    await t.set("publish", "done", final.status === "PUBLISHED" ? "Existing published product updated" : "Saved as draft for review");
  }

  await audit({ adminId: job.createdById, action: "product.import", entityType: "Product", entityId: product.id, details: { asin, jobId: job.id } });
  return { status: complete ? "COMPLETED" : "PARTIAL", productId: product.id };
}

export const SUPPORTED_MARKETPLACES = Object.values(MARKETPLACES).map((m) => m.name);
