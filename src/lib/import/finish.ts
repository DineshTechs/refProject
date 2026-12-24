import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { aiConfigured, AIError } from "@/lib/ai/client";
import { applyGeneratedContent, generateProductContent } from "@/lib/ai/product-content";
import { productSlugBase, uniqueSlug } from "@/lib/slug";
import { productSlugExists, publishBlockers, refreshCompleteness, runProductSeo, setProductStatus } from "@/lib/products/service";
import { updateInternalLinks } from "@/lib/seo/related";
import type { StageKey, StageStatus } from "@/lib/import/stages";
import { RetryableError } from "@/lib/import/errors";
import type { ManualDetails } from "@/lib/import/pipeline";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import type { ImportJob } from "@prisma/client";

export type ImportTracker = { warnings: string[]; set: (key: StageKey, status: StageStatus, message?: string) => Promise<void> };

type StoreProduct = {
  store: "Flipkart" | "Myntra";
  /** The product's id at the store. */
  storeId: string;
  productId: string;
  isExisting: boolean;
  manual?: ManualDetails;
  /** False when the store's page could not be read, so nobody has checked the details yet. */
  detailsRead: boolean;
};

/** The last stages of a Flipkart or Myntra import: checks, AI content, SEO, links and publishing. */
export async function finishStoreImport(
  job: ImportJob,
  t: ImportTracker,
  { store, storeId, productId, isExisting, manual, detailsRead }: StoreProduct,
): Promise<{ status: "COMPLETED" | "PARTIAL"; productId: string }> {
  const publishing = await getSettings("publishing");

  // 5. Data validation
  await t.set("data", "running");
  const missingNow = await refreshCompleteness(productId);
  const factsMissing = missingNow.filter((m) => m !== "overview" && m !== "shortDescription" && m !== "amazonApiData");
  await t.set("data", factsMissing.length ? "warning" : "done", factsMissing.length ? `Missing: ${factsMissing.join(", ")}` : "Required product facts present");

  // 6. AI content (only for new products; existing ones keep their editorial content)
  await t.set("ai", "running");
  const aiSettings = await getSettings("ai");
  if (isExisting) {
    await t.set("ai", "skipped", "Existing product: content kept.");
  } else if (!(await aiConfigured())) {
    await t.set("ai", "skipped", "AI not configured (add an API key in AI Settings).");
  } else if (!aiSettings.autoGenerateOnImport && !manual?.auto) {
    await t.set("ai", "skipped", "Automatic generation is turned off in AI Settings.");
  } else {
    try {
      const gen = await generateProductContent(productId, "all");
      await applyGeneratedContent(productId, gen.values);
      if (gen.values.title) {
        const fresh = await db.product.findUniqueOrThrow({ where: { id: productId } });
        const slug = await uniqueSlug(productSlugBase(gen.values.title, fresh.brand), (s) => productSlugExists(s, productId), fresh.slug);
        await db.product.update({ where: { id: productId }, data: { slug } });
      }
      await db.aIContentJob.create({
        data: {
          kind: "product_full",
          status: "COMPLETED",
          productId,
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
      await db.aIContentJob.create({ data: { kind: "product_full", status: "FAILED", productId, error: (e as Error).message, finishedAt: new Date() } });
      if (e instanceof AIError && e.retryable && job.attempts < job.maxAttempts) {
        await t.set("ai", "failed", `${e.message} Will retry.`);
        throw new RetryableError(e.message, 90);
      }
      await t.set("ai", "warning", (e as Error).message);
    }
  }

  // 7. SEO metadata
  await t.set("seo", "running");
  const p2 = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { seo: true } });
  if (!p2.seo?.metaTitle || !p2.seo?.metaDescription) {
    const title = p2.title.length > 60 ? p2.title.slice(0, 57).replace(/\s+\S*$/, "") : p2.title;
    const desc = p2.shortDescription?.slice(0, 158) ?? null;
    await db.productSeo.upsert({
      where: { productId },
      create: { productId, metaTitle: title, metaDescription: desc, ogTitle: title, ogDescription: desc },
      update: { metaTitle: p2.seo?.metaTitle || title, metaDescription: p2.seo?.metaDescription || desc },
    });
  }
  const fixed = manual?.auto ? (await applySeoFixes(productId)).changes : [];
  await t.set("seo", "done", `Metadata, canonical URL and social tags prepared${fixed.length ? `. Fixed: ${fixed.join("; ")}` : ""}`);

  // 8. Internal links
  await t.set("links", "running");
  const related = p2.status === "PUBLISHED" ? await updateInternalLinks(productId) : [];
  await t.set("links", p2.status === "PUBLISHED" ? "done" : "skipped", p2.status === "PUBLISHED" ? `${related.length} related products linked` : "Runs when the product is published");

  // 9. SEO validation
  await t.set("seoCheck", "running");
  await refreshCompleteness(productId);
  const report = await runProductSeo(productId);
  const errors = report.issues.filter((i) => i.severity === "error");
  await t.set("seoCheck", errors.length ? "warning" : "done", `Score ${report.score}/100${errors.length ? ` · ${errors.length} issue(s)` : ""}`);

  // 10. Draft or publish
  await t.set("publish", "running");
  const final = await db.product.findUniqueOrThrow({ where: { id: productId } });
  if (job.publishMode === "PUBLISH" && final.status !== "PUBLISHED") {
    const blockers = await publishBlockers(productId);
    if (!detailsRead) {
      await t.set("publish", "warning", `Saved as draft: the ${store} page could not be read, so check the details before publishing.`);
    } else if (blockers.length) {
      await t.set("publish", "warning", `Saved as draft: ${blockers.join(" ")}`);
    } else {
      await setProductStatus([productId], "PUBLISHED", job.createdById, { skipAudit: true });
      await t.set("publish", "done", "Published");
    }
  } else {
    if (final.status !== "PUBLISHED") {
      await db.product.update({ where: { id: productId }, data: { status: publishing.defaultImportMode === "DRAFT" ? "DRAFT" : "REVIEW" } });
    }
    await t.set("publish", "done", final.status === "PUBLISHED" ? "Existing published product updated" : "Saved as draft for review");
  }

  await audit({ adminId: job.createdById, action: `product.import_${store.toLowerCase()}`, entityType: "Product", entityId: productId, details: { storeId, jobId: job.id } });
  const done = await db.product.findUniqueOrThrow({ where: { id: productId }, select: { completeness: true } });
  return { status: done.completeness === "COMPLETE" ? "COMPLETED" : "PARTIAL", productId };
}
