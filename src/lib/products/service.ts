import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { slugify, uniqueSlug } from "@/lib/slug";
import { inspectAffiliateUrl } from "@/lib/amazon/url";
import { AMAZON_ONLY, isAmazonMarketplace } from "@/lib/affiliate/marketplace";
import { routedLinkStatus } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { FLIPKART_MARKETPLACE, inspectFlipkartUrl, isFlipkartHost, isFlipkartLink, withAffid } from "@/lib/flipkart/url";
import { inspectMyntraUrl, isMyntraHost, isMyntraLink, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { computeMissingFields, type Faq, type ProductInput } from "@/lib/products/schema";
import { clip } from "@/lib/seo/llms";
import { scoreProductSeo, type SeoReport } from "@/lib/seo/score";
import { updateInternalLinks, recomputeRelated } from "@/lib/seo/related";
import type { Prisma, PublishStatus } from "@prisma/client";

export class ProductError extends Error {}

export async function productSlugExists(slug: string, excludeId?: string) {
  const found = await db.product.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
  return !!found;
}

/** Returns the list of required fields missing for a product (from DB state). */
export async function refreshCompleteness(productId: string) {
  const p = await db.product.findUniqueOrThrow({
    where: { id: productId },
    include: { _count: { select: { images: true, affiliateLinks: true } } },
  });
  const missing = computeMissingFields({
    title: p.title,
    imageCount: p._count.images,
    affiliateLinkCount: p._count.affiliateLinks,
    primaryCategoryId: p.primaryCategoryId,
    shortDescription: p.shortDescription,
    overview: p.overview,
    dataSource: p.dataSource,
    hasApiData: !!p.apiFetchedAt || !isAmazonMarketplace(p.marketplace),
  });
  await db.product.update({
    where: { id: productId },
    data: { missingFields: missing, completeness: missing.length === 0 ? "COMPLETE" : "PARTIAL" },
  });
  return missing;
}

/** Publishing gate: returns blocking reasons, or [] when the product may be published. */
export async function publishBlockers(productId: string): Promise<string[]> {
  const publishing = await getSettings("publishing");
  const p = await db.product.findUniqueOrThrow({ where: { id: productId } });
  const missing = p.missingFields.filter((f) => f !== "amazonApiData");
  const blockers: string[] = [];
  if (missing.includes("affiliateLink")) blockers.push("An affiliate link is required to publish.");
  if (missing.includes("title")) blockers.push("A title is required.");
  if (!publishing.allowPublishIncomplete) {
    for (const f of missing) if (f !== "affiliateLink" && f !== "title") blockers.push(`Missing: ${f}`);
  }
  if (publishing.minSeoScoreToPublish > 0 && (p.seoScore ?? 0) < publishing.minSeoScoreToPublish) {
    blockers.push(`SEO score ${p.seoScore ?? 0} is below the minimum of ${publishing.minSeoScoreToPublish}.`);
  }
  return blockers;
}

/** Runs the SEO validator for a product and stores the score and issues. */
export async function runProductSeo(productId: string): Promise<SeoReport> {
  const p = await db.product.findUniqueOrThrow({
    where: { id: productId },
    include: {
      seo: true,
      images: true,
      _count: { select: { specifications: true, affiliateLinks: true, relatedFrom: true } },
    },
  });
  const others = await db.product.findMany({
    where: { id: { not: productId }, overview: { not: null }, primaryCategoryId: p.primaryCategoryId ?? undefined },
    select: { overview: true },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });
  const report = scoreProductSeo({
    title: p.title,
    slug: p.slug,
    metaTitle: p.seo?.metaTitle ?? null,
    metaDescription: p.seo?.metaDescription ?? null,
    focusKeyword: p.seo?.focusKeyword ?? null,
    canonicalUrl: p.seo?.canonicalUrl ?? null,
    noindex: p.seo?.noindex ?? false,
    shortDescription: p.shortDescription,
    overview: p.overview,
    highlights: p.highlights,
    benefits: p.benefits,
    useCases: p.useCases,
    pros: p.pros,
    cons: p.cons,
    faqs: (p.faqs as Faq[] | null) ?? [],
    sourceFeatures: p.sourceFeatures,
    specsCount: p._count.specifications,
    images: p.images.map((i) => ({ url: i.url, alt: i.alt })),
    brand: p.brand,
    hasPrimaryCategory: !!p.primaryCategoryId,
    relatedCount: p._count.relatedFrom,
    hasAffiliateLink: p._count.affiliateLinks > 0,
    otherOverviews: others.map((o) => o.overview!).filter(Boolean),
  });
  await db.product.update({
    where: { id: productId },
    data: { seoScore: report.score, seoIssues: report as unknown as Prisma.InputJsonValue },
  });
  return report;
}

/**
 * SEO automation on publish: metadata defaults, canonical, internal links,
 * related products, SEO validation and cache revalidation. Sitemaps are
 * generated dynamically from published records, so they update automatically.
 */
export async function onProductPublished(productId: string) {
  const p = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { seo: true, images: true } });
  // Fill missing metadata from content (never overwrite admin-edited values).
  const fallbackTitle = clip(p.title, 60, "");
  const fallbackDescription = p.shortDescription ? clip(p.shortDescription, 158) : null;
  await db.productSeo.upsert({
    where: { productId },
    create: {
      productId,
      metaTitle: fallbackTitle,
      metaDescription: fallbackDescription,
      ogTitle: fallbackTitle,
      ogDescription: p.shortDescription ? clip(p.shortDescription, 200) : null,
    },
    update: {
      metaTitle: p.seo?.metaTitle || fallbackTitle,
      metaDescription: p.seo?.metaDescription || fallbackDescription,
      ogTitle: p.seo?.ogTitle || p.seo?.metaTitle || fallbackTitle,
      ogDescription: p.seo?.ogDescription || p.seo?.metaDescription || (p.shortDescription ? clip(p.shortDescription, 200) : null),
    },
  });
  await updateInternalLinks(productId);
  await runProductSeo(productId);
  revalidatePublic(p.slug);
}

export function revalidatePublic(slug?: string) {
  try {
    if (slug) revalidatePath(`/product/${slug}`);
    revalidatePath("/", "layout");
  } catch {
    // revalidatePath is unavailable outside a request (e.g. in the worker); pages are dynamic anyway.
  }
}

/** Saves the full product editor payload. */
export async function saveProduct(productId: string, input: ProductInput, adminId: string | null, opts: { keepLinks?: boolean } = {}) {
  const existing = await db.product.findUnique({
    where: { id: productId },
    include: { images: true, affiliateLinks: true },
  });
  if (!existing) throw new ProductError("Product not found.");

  // Slug: keep unique; record a redirect if it changed on a published product.
  let slug = slugify(input.slug) || existing.slug;
  if (slug !== existing.slug) {
    slug = await uniqueSlug(slug, (s) => productSlugExists(s, productId));
  }

  // Affiliate links: validate host/ASIN; never rewrite the URL itself.
  const links = (opts.keepLinks ? [] : input.affiliateLinks).map((l, i) => {
    if (isFlipkartHost(l.url)) throw new ProductError(`Affiliate link ${i + 1} is a Flipkart link: put it in the Flipkart link field instead.`);
    if (isMyntraHost(l.url)) throw new ProductError(`Affiliate link ${i + 1} is a Myntra link: put it in the Myntra link field instead.`);
    const info = inspectAffiliateUrl(l.url);
    if (!info.valid) throw new ProductError(`Affiliate link ${i + 1}: ${info.error ?? "invalid Amazon URL"}`);
    if (info.asin && info.asin !== existing.asin && isAmazonMarketplace(existing.marketplace)) {
      throw new ProductError(`Affiliate link ${i + 1} points to ASIN ${info.asin}, but this product is ${existing.asin}.`);
    }
    return { ...l, tag: info.tag, isShort: info.isShortLink, asin: info.asin };
  });
  if (links.length && !links.some((l) => l.isPrimary)) links[0].isPrimary = true;

  // Flipkart: one link per product. An affid is added only when the link has none.
  let flipkart: { url: string; pid: string | null; affid: string | null } | null = null;
  if (!opts.keepLinks && input.flipkartUrl) {
    const f = inspectFlipkartUrl(input.flipkartUrl);
    if (!f.valid) throw new ProductError(`Flipkart link: ${f.error}`);
    const { affiliateId } = await getSettings("flipkart");
    const url = f.isShortLink ? input.flipkartUrl : withAffid(input.flipkartUrl, affiliateId);
    flipkart = { url, pid: f.pid, affid: new URL(url).searchParams.get("affid") };
  }

  // Myntra: one link per product, stored as the plain product page.
  let myntra: { url: string; id: string } | null = null;
  if (!opts.keepLinks && input.myntraUrl) {
    const m = inspectMyntraUrl(input.myntraUrl);
    if (!m.valid) throw new ProductError(`Myntra link: ${m.error}`);
    if (!m.id || !m.page) throw new ProductError("Myntra link: open the short link and paste the full product page link (it ends in a number and /buy).");
    myntra = { url: m.page, id: m.id };
  }
  const routes = await getLinkRoutes();

  const images = input.images.map((img, i) => ({ ...img, position: i }));
  if (images.length && !images.some((i) => i.isPrimary)) images[0].isPrimary = true;
  // Amazon images can only come from the API; admins may edit alt text/order but not add new ones by hand.
  const apiImageUrls = new Set(existing.images.filter((i) => i.source === "AMAZON_API").map((i) => i.url));
  for (const img of images) {
    if (img.source === "AMAZON_API" && !apiImageUrls.has(img.url)) img.source = "MANUAL_URL";
  }

  const categoryIds = [...new Set([...(input.primaryCategoryId ? [input.primaryCategoryId] : []), ...input.categoryIds])];

  const tagRecords = await Promise.all(
    [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))].map(async (name) => {
      const tslug = slugify(name);
      if (!tslug) return null;
      return db.tag.upsert({ where: { slug: tslug }, create: { name, slug: tslug }, update: {} });
    }),
  );

  const wasPublished = existing.status === "PUBLISHED";
  await db.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: productId },
      data: {
        title: input.title,
        slug,
        language: input.language,
        brand: input.brand || null,
        manufacturer: input.manufacturer || null,
        model: input.model || null,
        sourceTitle: existing.dataSource === "CREATORS_API" ? existing.sourceTitle : input.sourceTitle || null,
        shortDescription: input.shortDescription || null,
        overview: input.overview || null,
        highlights: input.highlights,
        benefits: input.benefits,
        useCases: input.useCases,
        pros: input.pros,
        cons: input.cons,
        faqs: input.faqs,
        relatedSearchTerms: input.relatedSearchTerms,
        editorialNote: input.editorialNote || null,
        accentColor: input.accentColor ? input.accentColor.toLowerCase() : null,
        primaryCategoryId: input.primaryCategoryId || null,
        // A category a person picks in the editor is trusted over the automatic check.
        ...((input.primaryCategoryId || null) !== existing.primaryCategoryId
          ? { categoryByPerson: !!input.primaryCategoryId, categoryCheckedAt: input.primaryCategoryId ? new Date() : null }
          : {}),
        isFeatured: input.isFeatured,
        isTrending: input.isTrending,
        isRecommended: input.isRecommended,
        tags: { set: tagRecords.filter(Boolean).map((t) => ({ id: t!.id })) },
      },
    });

    await tx.productCategory.deleteMany({ where: { productId, categoryId: { notIn: categoryIds } } });
    for (const categoryId of categoryIds) {
      await tx.productCategory.upsert({
        where: { productId_categoryId: { productId, categoryId } },
        create: { productId, categoryId },
        update: {},
      });
    }

    await tx.productImage.deleteMany({ where: { productId } });
    if (images.length) {
      await tx.productImage.createMany({
        data: images.map((img) => {
          const prev = existing.images.find((e) => e.url === img.url);
          return {
            productId,
            url: img.url,
            alt: img.alt || null,
            isPrimary: img.isPrimary,
            position: img.position,
            source: img.source,
            width: prev?.width ?? null,
            height: prev?.height ?? null,
            fetchedAt: prev?.fetchedAt ?? null,
          };
        }),
      });
    }

    // Specifications: API-sourced specs are preserved as verified; manual ones as entered.
    await tx.productSpecification.deleteMany({ where: { productId } });
    const seenSpec = new Set<string>();
    const specs = input.specifications.filter((s) => {
      const k = s.name.toLowerCase();
      if (seenSpec.has(k)) return false;
      seenSpec.add(k);
      return true;
    });
    if (specs.length) {
      await tx.productSpecification.createMany({
        data: specs.map((s, i) => ({
          productId,
          name: s.name,
          value: s.value,
          group: s.group || null,
          source: s.source,
          verified: s.source === "CREATORS_API" ? true : s.verified,
          position: i,
        })),
      });
    }

    const keepIds = links.filter((l) => l.id).map((l) => l.id!);
    if (!opts.keepLinks) await tx.affiliateLink.deleteMany({ where: { productId, ...AMAZON_ONLY, id: { notIn: keepIds } } });
    if (!opts.keepLinks) {
      const before = existing.affiliateLinks.filter(isFlipkartLink);
      const same = flipkart ? before.find((e) => e.url === flipkart.url || e.url === input.flipkartUrl) : undefined;
      await tx.affiliateLink.deleteMany({ where: { productId, marketplace: FLIPKART_MARKETPLACE, ...(same ? { id: { not: same.id } } : {}) } });
      if (flipkart && !same) {
        await tx.affiliateLink.create({
          data: {
            productId,
            asin: existing.asin,
            marketplace: FLIPKART_MARKETPLACE,
            url: flipkart.url,
            externalId: flipkart.pid,
            trackingTag: flipkart.affid,
            isPrimary: false,
            ...routedLinkStatus({ marketplace: FLIPKART_MARKETPLACE, url: flipkart.url, trackingTag: flipkart.affid }, routes),
            lastCheckedAt: new Date(),
            priceAmount: null,
            priceCurrency: null,
            priceDisplay: null,
            mrpDisplay: null,
            inStock: null,
            offerFetchedAt: null,
          },
        });
      }
    }
    if (!opts.keepLinks) {
      const same = myntra ? existing.affiliateLinks.find((e) => isMyntraLink(e) && e.url === myntra.url) : undefined;
      await tx.affiliateLink.deleteMany({ where: { productId, marketplace: MYNTRA_MARKETPLACE, ...(same ? { id: { not: same.id } } : {}) } });
      if (myntra && !same) {
        await tx.affiliateLink.create({
          data: {
            productId,
            asin: existing.asin,
            marketplace: MYNTRA_MARKETPLACE,
            url: myntra.url,
            externalId: myntra.id,
            isPrimary: false,
            ...routedLinkStatus({ marketplace: MYNTRA_MARKETPLACE, url: myntra.url }, routes),
            lastCheckedAt: new Date(),
          },
        });
      }
    }
    for (const l of links) {
      // A short link has no visible tag: keep the tag found when it was resolved.
      const before = existing.affiliateLinks.find((e) => e.url === l.url);
      const status = l.isShort || l.tag ? "ACTIVE" : "MISSING_TAG";
      const data = {
        url: l.url,
        trackingTag: l.tag ?? before?.trackingTag ?? null,
        isPrimary: l.isPrimary,
        status: status as "ACTIVE" | "MISSING_TAG",
        statusNote: status === "MISSING_TAG" ? "No ?tag= parameter found; clicks may not be attributed." : null,
        lastCheckedAt: new Date(),
      };
      if (l.id && existing.affiliateLinks.some((e) => e.id === l.id)) {
        await tx.affiliateLink.update({ where: { id: l.id }, data });
      } else {
        // An Amazon link added to a product imported from another store carries its own ASIN and Amazon marketplace.
        const fromOther = !isAmazonMarketplace(existing.marketplace);
        await tx.affiliateLink.create({
          data: { ...data, productId, asin: fromOther ? (l.asin ?? existing.asin) : existing.asin, marketplace: fromOther ? "IN" : existing.marketplace },
        });
      }
    }

    const seo = input.seo;
    const seoData = {
      metaTitle: seo.metaTitle || null,
      metaDescription: seo.metaDescription || null,
      canonicalUrl: seo.canonicalUrl || null,
      ogTitle: seo.ogTitle || null,
      ogDescription: seo.ogDescription || null,
      ogImage: seo.ogImage || null,
      focusKeyword: seo.focusKeyword || null,
      keywords: seo.keywords,
      noindex: seo.noindex,
    };
    await tx.productSeo.upsert({ where: { productId }, create: { productId, ...seoData }, update: seoData });

    if (slug !== existing.slug && wasPublished) {
      const from = `/product/${existing.slug}`;
      await tx.redirect.upsert({
        where: { fromPath: from },
        create: { fromPath: from, toPath: `/product/${slug}`, statusCode: 301, note: "Auto: product slug changed" },
        update: { toPath: `/product/${slug}`, isActive: true },
      });
      // Avoid redirect chains: point older redirects at the new URL.
      await tx.redirect.updateMany({ where: { toPath: from }, data: { toPath: `/product/${slug}` } });
    }
  });

  await refreshCompleteness(productId);
  await setProductStatus([productId], input.status, adminId, { skipAudit: true });
  await runProductSeo(productId);
  if (wasPublished) revalidatePublic(existing.slug);
  return { slug };
}

/** Changes status for many products, enforcing the publishing gate. */
export async function setProductStatus(
  ids: string[],
  status: PublishStatus,
  adminId: string | null,
  opts: { skipAudit?: boolean } = {},
) {
  const results: { id: string; ok: boolean; reason?: string }[] = [];
  for (const id of ids) {
    const p = await db.product.findUnique({ where: { id }, select: { status: true, publishedAt: true, slug: true } });
    if (!p) {
      results.push({ id, ok: false, reason: "Not found" });
      continue;
    }
    if (status === "PUBLISHED") {
      const blockers = await publishBlockers(id);
      if (blockers.length) {
        if (p.status === "PUBLISHED") {
          // Keep it live but report issues introduced by the edit.
          results.push({ id, ok: true, reason: blockers.join(" ") });
          continue;
        }
        results.push({ id, ok: false, reason: blockers.join(" ") });
        continue;
      }
    }
    await db.product.update({
      where: { id },
      data: { status, publishedAt: status === "PUBLISHED" ? (p.publishedAt ?? new Date()) : p.publishedAt },
    });
    if (status === "PUBLISHED") await onProductPublished(id);
    else if (p.status === "PUBLISHED") {
      await recomputeRelated(id);
      await db.productRelation.deleteMany({ where: { toId: id } });
      revalidatePublic(p.slug);
    }
    results.push({ id, ok: true });
  }
  if (!opts.skipAudit) {
    const { audit } = await import("@/lib/audit");
    await audit({ adminId, action: `product.status_${status.toLowerCase()}`, entityType: "Product", details: { ids, results } });
  }
  return results;
}

export async function deleteProducts(ids: string[], adminId: string | null) {
  const products = await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true, title: true, status: true } });
  await db.product.deleteMany({ where: { id: { in: ids } } });
  const { audit } = await import("@/lib/audit");
  await audit({ adminId, action: "product.delete", entityType: "Product", details: { products: products.map((p) => ({ id: p.id, title: p.title })) } });
  for (const p of products) if (p.status === "PUBLISHED") revalidatePublic(p.slug);
  return products.length;
}

/** Makes a category the main one of many products. Returns null when the category does not exist. */
export async function setProductsCategory(ids: string[], categoryId: string, adminId: string) {
  const cat = await db.category.findUnique({ where: { id: categoryId } });
  if (!cat) return null;
  // MongoDB has no skipDuplicates: only create links that do not exist yet.
  const existing = await db.productCategory.findMany({ where: { categoryId, productId: { in: ids } }, select: { productId: true } });
  const have = new Set(existing.map((e) => e.productId));
  const missing = ids.filter((productId) => !have.has(productId));
  await db.$transaction([
    db.product.updateMany({ where: { id: { in: ids } }, data: { primaryCategoryId: categoryId } }),
    db.productCategory.createMany({ data: missing.map((productId) => ({ productId, categoryId })) }),
  ]);
  for (const id of ids) await refreshCompleteness(id);
  const { audit } = await import("@/lib/audit");
  await audit({ adminId, action: "product.bulk_category", entityType: "Product", details: { ids, categoryId } });
  return cat;
}
