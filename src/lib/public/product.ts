import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { amazonDataFresh, offerFresh } from "@/lib/amazon/sync";
import { getSiteConfig, categoryTrail, productCardSelect, toCards } from "@/lib/public/data";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import type { Faq } from "@/lib/products/schema";

const productInclude = {
  images: { orderBy: [{ isPrimary: "desc" as const }, { position: "asc" as const }] },
  specifications: { orderBy: { position: "asc" as const } },
  affiliateLinks: { orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }] },
  primaryCategory: { select: { id: true, name: true, slug: true } },
  seo: true,
  tags: { select: { name: true, slug: true } },
};

const loadBySlug = cache((slug: string) => db.product.findUnique({ where: { slug }, include: productInclude }));
const loadById = cache((id: string) => db.product.findUnique({ where: { id }, include: productInclude }));

/**
 * Everything the product page renders, with Amazon display rules applied:
 *  - Amazon-sourced images, features and specs are only shown while the API
 *    data is fresh (≤ itemCacheHours, max 24 h). Manual entries always show.
 *  - Price/availability only when enabled and the offer is fresh (≤ 1 h).
 *  - Only links that are not marked broken are used for the buy button.
 */
export async function getProductView(by: { slug: string } | { id: string }) {
  const p = "slug" in by ? await loadBySlug(by.slug) : await loadById(by.id);
  if (!p) return null;
  const { amazon, compliance } = await getSiteConfig();
  const fresh = amazonDataFresh(p.apiFetchedAt, amazon.itemCacheHours);

  const images = p.images.filter((i) => i.source !== "AMAZON_API" || fresh);
  const specs = p.specifications.filter((s) => s.verified && (s.source !== "CREATORS_API" || fresh));
  const showOffer = amazon.showPrices && !!p.priceDisplay && offerFresh(p.offerFetchedAt, amazon.offerCacheMinutes);
  const link = p.affiliateLinks.find((l) => l.status !== "BROKEN") ?? null;
  const marketplace = getMarketplace(p.marketplace);
  const faqs = ((p.faqs as Faq[] | null) ?? []).filter((f) => f.question?.trim() && f.answer?.trim());

  const [trail, related, guides, comparisons] = await Promise.all([
    categoryTrail(p.primaryCategoryId),
    db.productRelation
      .findMany({
        where: { fromId: p.id, to: { status: "PUBLISHED" } },
        orderBy: { score: "desc" },
        take: 8,
        select: { to: { select: productCardSelect } },
      })
      .then((r) => toCards(r.map((x) => x.to))),
    db.buyingGuide.findMany({
      where: { status: "PUBLISHED", items: { some: { productId: p.id } } },
      select: { title: true, slug: true, intro: true, kind: true },
      take: 4,
      orderBy: { publishedAt: "desc" },
    }),
    db.comparison.findMany({
      where: { status: "PUBLISHED", items: { some: { productId: p.id } } },
      select: { title: true, slug: true },
      take: 4,
      orderBy: { viewCount: "desc" },
    }),
  ]);

  const features = fresh || p.dataSource !== "CREATORS_API" ? p.sourceFeatures : [];
  return {
    product: p,
    highlightsOrFeatures: p.highlights.length ? p.highlights : features,
    images,
    specs,
    features,
    offer: showOffer
      ? { display: p.priceDisplay!, at: p.offerFetchedAt!, amount: p.priceAmount?.toString() ?? null, currency: p.priceCurrency, availability: p.availabilityText, availabilityType: p.availabilityType }
      : null,
    link,
    storeLabel: marketplace?.storeLabel ?? "Amazon",
    faqs,
    trail,
    related,
    guides,
    comparisons,
    compliance,
  };
}

export type ProductView = NonNullable<Awaited<ReturnType<typeof getProductView>>>;
