import "server-only";
import { appLinkUrl } from "@/lib/affiliate/app-link";
import { cache } from "react";
import { db } from "@/lib/db";
import { amazonDataFresh, offerFresh } from "@/lib/amazon/sync";
import { getSiteConfig, categoryTrail, productCardSelect, toCards } from "@/lib/public/data";
import { MARKETPLACES, type MarketplaceCode } from "@/lib/amazon/marketplaces";
import { answeredFaqs, plainSource, splitCons } from "@/lib/content/listing-gaps";
import type { Faq } from "@/lib/products/schema";
import { isAmazonLink } from "@/lib/affiliate/marketplace";
import { showsMyntra } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { isFlipkartLink } from "@/lib/flipkart/url";
import { isMyntraLink } from "@/lib/myntra/url";
import { flipkartOfferFresh } from "@/lib/flipkart/api";
import { comparePrices, type StoreOffer } from "@/lib/public/price-compare";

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
  const saved = "slug" in by ? await loadBySlug(by.slug) : await loadById(by.id);
  if (!saved) return null;
  // Gaps in the store listing are not drawbacks of the product: they get their own list.
  const { cons, checks } = splitCons(saved.cons);
  const plain = (list: string[]) => list.map(plainSource);
  const p = {
    ...saved,
    shortDescription: saved.shortDescription && plainSource(saved.shortDescription),
    overview: saved.overview && plainSource(saved.overview),
    benefits: plain(saved.benefits),
    useCases: plain(saved.useCases),
    pros: plain(saved.pros),
    cons: plain(cons),
  };
  const [{ amazon, compliance, flipkart: fkSettings }, routes] = await Promise.all([getSiteConfig(), getLinkRoutes()]);
  const fresh = amazonDataFresh(p.apiFetchedAt, amazon.itemCacheHours);

  const images = p.images.filter((i) => i.source !== "AMAZON_API" || fresh);
  const specs = p.specifications.filter((s) => s.verified && (s.source !== "CREATORS_API" || fresh));
  const showOffer = amazon.showPrices && !!p.priceDisplay && offerFresh(p.offerFetchedAt, amazon.offerCacheMinutes);
  const link = p.affiliateLinks.find((l) => l.status !== "BROKEN" && isAmazonLink(l)) ?? null;
  const fkLink = p.affiliateLinks.find((l) => l.status !== "BROKEN" && isFlipkartLink(l)) ?? null;
  const myLink = (showsMyntra(routes) && p.affiliateLinks.find((l) => l.status !== "BROKEN" && isMyntraLink(l))) || null;
  const fkPriced =
    !!fkLink && fkSettings.enabled && fkSettings.showPrices && !!fkLink.priceDisplay && flipkartOfferFresh(fkLink.offerFetchedAt, fkSettings.priceCacheHours);
  // Products imported from Flipkart or Myntra have that store as marketplace; their Amazon links are Amazon.in.
  const marketplace = MARKETPLACES[p.marketplace as MarketplaceCode] ?? MARKETPLACES.IN;
  const asked = ((p.faqs as Faq[] | null) ?? []).filter((f) => f.question?.trim() && f.answer?.trim());
  const faqs = answeredFaqs(asked).map((f) => ({ ...f, answer: plainSource(f.answer) }));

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
  const storeLabel = marketplace?.storeLabel ?? "Amazon";
  const offers: StoreOffer[] = [];
  if (link) {
    offers.push({
      store: "amazon",
      label: storeLabel,
      linkId: link.id,
      appUrl: appLinkUrl(link, routes),
      price: showOffer ? { amount: p.priceAmount ?? null, display: p.priceDisplay!, at: p.offerFetchedAt! } : null,
    });
  }
  if (fkLink) {
    offers.push({
      store: "flipkart",
      label: "Flipkart",
      linkId: fkLink.id,
      appUrl: appLinkUrl(fkLink, routes),
      price: fkPriced ? { amount: fkLink.priceAmount ?? null, display: fkLink.priceDisplay!, at: fkLink.offerFetchedAt!, mrp: fkLink.mrpDisplay } : null,
      inStock: fkPriced ? fkLink.inStock : null,
    });
  }
  // Myntra has no price API, so its row always says to check the price there.
  if (myLink) offers.push({ store: "myntra", label: "Myntra", linkId: myLink.id, appUrl: appLinkUrl(myLink, routes), price: null });
  const otherOffers = offers.filter((o) => o.store !== "amazon");
  return {
    product: p,
    highlightsOrFeatures: p.highlights.length ? p.highlights : features,
    images,
    specs,
    features,
    offer: showOffer
      ? { display: p.priceDisplay!, at: p.offerFetchedAt!, amount: p.priceAmount?.toString() ?? null, currency: p.priceCurrency, availability: p.availabilityText, availabilityType: p.availabilityType }
      : null,
    link: link ? { ...link, appUrl: appLinkUrl(link, routes) } : null,
    /** Buttons for the stores other than Amazon. */
    otherOffers,
    /** One row per store; only shown when the product is linked at a store other than Amazon. */
    priceComparison: otherOffers.length ? comparePrices(offers) : null,
    storeLabel,
    faqs,
    /** What the store listing leaves out, for the buyer to check. */
    checks: plain(checks),
    trail,
    related,
    guides,
    comparisons,
    compliance,
    /** What has to be said next to the buttons about earning at the other stores. */
    storeStatements: [fkLink ? compliance.flipkartStatement : "", myLink ? compliance.myntraStatement : ""],
  };
}

export type ProductView = NonNullable<Awaited<ReturnType<typeof getProductView>>>;
