import "server-only";
import { db } from "@/lib/db";
import { escapeRegex } from "@/lib/mongo";
import { offerFresh, amazonDataFresh } from "@/lib/amazon/sync";
import { flipkartOfferFresh } from "@/lib/flipkart/api";
import { FLIPKART_MARKETPLACE, isFlipkartLink } from "@/lib/flipkart/url";
import { isMyntraLink, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { AMAZON_ONLY, isAmazonLink } from "@/lib/affiliate/marketplace";
import { storeOfMarketplace } from "@/lib/affiliate/ids";
import { getSiteConfig } from "@/lib/public/data";
import { ProductError, publishBlockers, saveProduct } from "@/lib/products/service";
import type { Faq, ProductInput } from "@/lib/products/schema";
import { LINK_FIELDS, type ListQuery, type ProductPatch } from "@/lib/public-api/schema";
import type { Prisma } from "@prisma/client";

const include = {
  images: { orderBy: [{ isPrimary: "desc" as const }, { position: "asc" as const }] },
  specifications: { orderBy: { position: "asc" as const } },
  affiliateLinks: { orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }] },
  primaryCategory: { select: { id: true, name: true, slug: true } },
  categories: { select: { category: { select: { id: true, name: true, slug: true } } } },
  tags: { select: { name: true } },
  seo: true,
};
type FullProduct = Prisma.ProductGetPayload<{ include: typeof include }>;
type SiteConfig = Awaited<ReturnType<typeof getSiteConfig>>;

/** The parts Amazon's API supplied may only be passed on while fresh, the same rule the product page follows. */
function visibleParts(p: FullProduct, config: SiteConfig) {
  const fresh = amazonDataFresh(p.apiFetchedAt, config.amazon.itemCacheHours);
  return {
    fresh,
    images: p.images.filter((i) => fresh || i.source !== "AMAZON_API"),
    specs: p.specifications.filter((s) => fresh || s.source !== "CREATORS_API"),
  };
}

/** One product as the API returns it. Editable fields carry the names PATCH accepts. */
function toApiProduct(p: FullProduct, config: SiteConfig) {
  const { amazon, flipkart, baseUrl } = config;
  const { fresh, images, specs } = visibleParts(p, config);
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  const amazonPrice = amazon.showPrices && !!p.priceDisplay && offerFresh(p.offerFetchedAt, amazon.offerCacheMinutes);
  return {
    id: p.id,
    asin: p.asin,
    store: storeOfMarketplace(p.marketplace).toLowerCase(),
    url: `${baseUrl}/product/${p.slug}`,
    slug: p.slug,
    status: p.status,
    language: p.language,
    title: p.title,
    sourceTitle: p.sourceTitle,
    brand: p.brand,
    manufacturer: p.manufacturer,
    model: p.model,
    shortDescription: p.shortDescription,
    overview: p.overview,
    features: fresh || p.dataSource !== "CREATORS_API" ? p.sourceFeatures : [],
    highlights: p.highlights,
    benefits: p.benefits,
    useCases: p.useCases,
    pros: p.pros,
    cons: p.cons,
    faqs: (p.faqs as Faq[] | null) ?? [],
    relatedSearchTerms: p.relatedSearchTerms,
    editorialNote: p.editorialNote,
    accentColor: p.accentColor,
    categoryId: p.primaryCategoryId,
    categoryIds: p.categories.map((c) => c.category.id),
    category: p.primaryCategory,
    categories: p.categories.map((c) => c.category),
    tags: p.tags.map((t) => t.name),
    isFeatured: p.isFeatured,
    isTrending: p.isTrending,
    isRecommended: p.isRecommended,
    images: images.map((i) => ({ url: i.url, alt: i.alt, isPrimary: i.isPrimary, width: i.width, height: i.height })),
    specifications: specs.map((s) => ({ name: s.name, value: s.value, group: s.group, verified: s.verified })),
    amazonLinks: p.affiliateLinks.filter(isAmazonLink).map((l) => ({ url: l.url, isPrimary: l.isPrimary })),
    flipkartUrl: p.affiliateLinks.find(isFlipkartLink)?.url ?? null,
    myntraUrl: p.affiliateLinks.find(isMyntraLink)?.url ?? null,
    links: p.affiliateLinks.map((l) => {
      const priced = isFlipkartLink(l) && flipkart.enabled && flipkart.showPrices && !!l.priceDisplay && flipkartOfferFresh(l.offerFetchedAt, flipkart.priceCacheHours);
      return {
        store: storeOfMarketplace(l.marketplace).toLowerCase(),
        url: l.url,
        /** Counts the click in this site's analytics, then opens the store. */
        buyUrl: `${baseUrl}/go/${l.id}?pl=api`,
        status: l.status,
        price: priced ? { amount: l.priceAmount, display: l.priceDisplay, mrp: l.mrpDisplay, inStock: l.inStock, checkedAt: iso(l.offerFetchedAt) } : null,
      };
    }),
    price: amazonPrice ? { amount: p.priceAmount, currency: p.priceCurrency, display: p.priceDisplay, availability: p.availabilityText, checkedAt: iso(p.offerFetchedAt) } : null,
    seo: {
      metaTitle: p.seo?.metaTitle ?? null,
      metaDescription: p.seo?.metaDescription ?? null,
      canonicalUrl: p.seo?.canonicalUrl ?? null,
      ogTitle: p.seo?.ogTitle ?? null,
      ogDescription: p.seo?.ogDescription ?? null,
      ogImage: p.seo?.ogImage ?? null,
      focusKeyword: p.seo?.focusKeyword ?? null,
      keywords: p.seo?.keywords ?? [],
      noindex: p.seo?.noindex ?? false,
    },
    seoScore: p.seoScore,
    completeness: p.completeness,
    missingFields: p.missingFields,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    publishedAt: iso(p.publishedAt),
  };
}

export async function listProducts(q: ListQuery) {
  const where: Prisma.ProductWhereInput = {};
  if (q.status !== "all") where.status = q.status.toUpperCase() as Prisma.ProductWhereInput["status"];
  if (q.updatedSince) where.updatedAt = { gte: q.updatedSince };
  // Prisma runs case-insensitive filters as patterns on MongoDB, so signs such as "(" are escaped.
  if (q.brand) where.brand = { equals: escapeRegex(q.brand), mode: "insensitive" };
  if (q.store) where.affiliateLinks = { some: q.store === "amazon" ? AMAZON_ONLY : { marketplace: q.store === "flipkart" ? FLIPKART_MARKETPLACE : MYNTRA_MARKETPLACE } };
  if (q.q) {
    const contains = { contains: escapeRegex(q.q), mode: "insensitive" as const };
    where.OR = [{ title: contains }, { brand: contains }, { asin: q.q.toUpperCase() }];
  }
  if (q.category) where.categories = { some: { category: { OR: [{ id: q.category }, { slug: q.category }] } } };

  // By id, not by date: a product edited while another site reads the pages must not shift the others.
  const page = { where, orderBy: { id: "asc" as const }, skip: (q.page - 1) * q.limit, take: q.limit };
  const total = await db.product.count({ where });
  const data =
    q.view === "ids"
      ? await db.product.findMany({ ...page, select: { id: true, slug: true, status: true, updatedAt: true } })
      : await Promise.all([db.product.findMany({ ...page, include }), getSiteConfig()]).then(([rows, config]) => rows.map((p) => toApiProduct(p, config)));
  return { data, page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) };
}

const load = (idOrSlug: string) => db.product.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] }, include });

export async function getProduct(idOrSlug: string) {
  const p = await load(idOrSlug);
  return p ? toApiProduct(p, await getSiteConfig()) : null;
}

/**
 * Saves the sent fields through the same code as the product editor, so link checks,
 * redirects for changed addresses, SEO scoring and the publishing rules all apply.
 */
export async function patchProduct(idOrSlug: string, patch: ProductPatch) {
  const p = await load(idOrSlug);
  if (!p) return null;
  const config = await getSiteConfig();
  const shown = visibleParts(p, config);

  const wanted = [...new Set([...(patch.categoryId ? [patch.categoryId] : []), ...(patch.categoryIds ?? [])])];
  if (wanted.length) {
    const found = new Set((await db.category.findMany({ where: { id: { in: wanted } }, select: { id: true } })).map((c) => c.id));
    const missing = wanted.find((id) => !found.has(id));
    if (missing) throw new ProductError(`Category "${missing}" does not exist. Get the ids from /api/v1/categories.`);
  }
  if (patch.features && p.dataSource === "CREATORS_API") throw new ProductError("features: this product's features come from Amazon and can't be edited.");

  const { categoryId, categoryIds, features, images, specifications, amazonLinks, flipkartUrl, myntraUrl, accentColor, seo, ...plain } = patch;

  // Lists replace what the API shows. Amazon parts it had to hide are kept, since the caller could not know about them.
  const nextImages: ProductInput["images"] = [
    ...(images ?? shown.images).map((i) => ({ url: i.url, alt: i.alt ?? "", isPrimary: i.isPrimary, source: p.images.find((e) => e.url === i.url)?.source ?? ("MANUAL_URL" as const) })),
    ...p.images
      .filter((e) => !shown.images.includes(e) && !images?.some((i) => i.url === e.url))
      .map((e) => ({ url: e.url, alt: e.alt ?? "", isPrimary: images?.some((i) => i.isPrimary) ? false : e.isPrimary, source: e.source })),
  ];
  const nextSpecs: ProductInput["specifications"] = [
    ...(specifications ?? shown.specs).map((s) => {
      const same = p.specifications.find((e) => e.name === s.name && e.value === s.value);
      return { name: s.name, value: s.value, group: s.group, source: same?.source === "CREATORS_API" ? ("CREATORS_API" as const) : ("MANUAL" as const), verified: s.verified ?? same?.verified ?? false };
    }),
    ...p.specifications.filter((e) => !shown.specs.includes(e)).map((e) => ({ name: e.name, value: e.value, group: e.group, source: "CREATORS_API" as const, verified: true })),
  ];

  const amazonNow = p.affiliateLinks.filter(isAmazonLink);
  const input: ProductInput = {
    title: p.title,
    slug: p.slug,
    status: p.status,
    language: p.language === "hi" ? "hi" : "en",
    brand: p.brand,
    manufacturer: p.manufacturer,
    model: p.model,
    sourceTitle: p.sourceTitle,
    shortDescription: p.shortDescription,
    overview: p.overview,
    highlights: p.highlights,
    benefits: p.benefits,
    useCases: p.useCases,
    pros: p.pros,
    cons: p.cons,
    faqs: (p.faqs as Faq[] | null) ?? [],
    relatedSearchTerms: p.relatedSearchTerms,
    editorialNote: p.editorialNote,
    tags: p.tags.map((t) => t.name),
    isFeatured: p.isFeatured,
    isTrending: p.isTrending,
    isRecommended: p.isRecommended,
    ...plain,
    accentColor: (accentColor === undefined ? p.accentColor : accentColor) ?? "",
    primaryCategoryId: categoryId === undefined ? p.primaryCategoryId : categoryId,
    categoryIds: categoryIds ?? p.categories.map((c) => c.category.id),
    images: nextImages,
    specifications: nextSpecs,
    // Known links keep their id, and with it their clicks.
    affiliateLinks: amazonLinks ? amazonLinks.map((l) => ({ ...l, id: amazonNow.find((e) => e.url === l.url)?.id })) : amazonNow.map((l) => ({ id: l.id, url: l.url, isPrimary: l.isPrimary })),
    flipkartUrl: (flipkartUrl === undefined ? p.affiliateLinks.find(isFlipkartLink)?.url : flipkartUrl) ?? "",
    myntraUrl: (myntraUrl === undefined ? p.affiliateLinks.find(isMyntraLink)?.url : myntraUrl) ?? "",
    seo: {
      metaTitle: p.seo?.metaTitle,
      metaDescription: p.seo?.metaDescription,
      canonicalUrl: p.seo?.canonicalUrl,
      ogTitle: p.seo?.ogTitle,
      ogDescription: p.seo?.ogDescription,
      ogImage: p.seo?.ogImage,
      focusKeyword: p.seo?.focusKeyword,
      keywords: p.seo?.keywords ?? [],
      noindex: p.seo?.noindex ?? false,
      ...seo,
    },
  };
  await saveProduct(p.id, input, null, { keepLinks: !LINK_FIELDS.some((k) => patch[k] !== undefined) });
  if (features) await db.product.update({ where: { id: p.id }, data: { sourceFeatures: features } });

  const product = (await getProduct(p.id))!;
  const warnings: string[] = [];
  if (patch.status === "PUBLISHED" && product.status !== "PUBLISHED") warnings.push(`Saved, but not published: ${(await publishBlockers(p.id)).join(" ")}`);
  return { product, warnings };
}
