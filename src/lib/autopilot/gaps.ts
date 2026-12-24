import "server-only";
import type { Prisma } from "@prisma/client";
import { verifyCategory } from "@/lib/categories/verify";
import { getCreatorsConfig, getItems, missingConfig } from "@/lib/amazon/creators-api";
import { mapCreatorsItem } from "@/lib/amazon/mapper";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { applyApiData, suggestCategoryId } from "@/lib/amazon/sync";
import { buildAffiliateUrl } from "@/lib/amazon/url";
import { NO_NAME } from "@/lib/autopilot/draft-rules";
import { FILL_JOB } from "@/lib/autopilot/seo-tries";
import { db } from "@/lib/db";
import { routedLinkStatus } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { isMyntraLink, inspectMyntraUrl } from "@/lib/myntra/url";
import { fetchMyntraHtml, parseMyntraProductHtml } from "@/lib/scraper/myntra-page";
import { FLIPKART_MARKETPLACE, flipkartPageUrl, inspectFlipkartUrl, withAffid } from "@/lib/flipkart/url";
import { autoFillDetails, type DetailsSource } from "@/lib/import/auto-details";
import { applyManualMedia } from "@/lib/import/manual-media";
import { refreshCompleteness } from "@/lib/products/service";
import { fetchAmazonProductHtml, parseAmazonProductHtml } from "@/lib/scraper/amazon-page";
import { fetchFlipkartHtml, parseFlipkartProductHtml } from "@/lib/scraper/flipkart-page";
import { getSettings } from "@/lib/settings";

/**
 * Fills what a product lacks from real sources only: its affiliate link from
 * the site's own ID, its name, picture and facts from the official API or the
 * store page, facts also from web research, and its category from the site's
 * existing ones. Nothing that a person or an earlier import entered is replaced.
 */

/** Where filled-in details came from, for the check before publishing. */
export type FillOutput = { listing?: string; source?: DetailsSource | "api" };

export const FEW_FACTS = 2;

const load = (id: string) =>
  db.product.findUniqueOrThrow({
    where: { id },
    select: {
      id: true, asin: true, marketplace: true, title: true, brand: true, language: true, detailPageUrl: true, sourceFeatures: true, primaryCategoryId: true, shortDescription: true,
      _count: { select: { images: true, specifications: true, affiliateLinks: true } },
    },
  });
type Loaded = Awaited<ReturnType<typeof load>>;

/** Whether the store or the web has to be asked for something. */
const lacksDetails = (p: Loaded) => !p._count.images || NO_NAME.test(p.title) || p.sourceFeatures.length + p._count.specifications < FEW_FACTS;

export async function hasGaps(id: string): Promise<boolean> {
  const p = await load(id);
  return lacksDetails(p) || !p.primaryCategoryId || !p._count.affiliateLinks;
}

/** One counted try to fill everything that is missing. Says what it filled. */
export async function fillGaps(id: string, opts: { webSearch: boolean; maySpend: () => Promise<void> }): Promise<string[]> {
  const row = await db.aIContentJob.create({ data: { kind: FILL_JOB, status: "RUNNING", productId: id } });
  const output: FillOutput = {};
  const fixed: string[] = [];
  let error: string | null = null;
  try {
    let p = await load(id);
    if (!p._count.affiliateLinks && (await addLink(p))) fixed.push("Affiliate link added");
    if (lacksDetails(p)) {
      fixed.push(...(await addDetails(p, opts, output)));
      p = await load(id);
    }
    if (!p.primaryCategoryId) {
      const name = await addCategory(p, opts.maySpend);
      if (name) fixed.push(`Category set to ${name}`);
    }
  } catch (e) {
    error = (e as Error).message;
  }
  await refreshCompleteness(id);
  await db.aIContentJob.updateMany({ where: { id: row.id }, data: { status: error ? "FAILED" : "COMPLETED", error, output: output as Prisma.InputJsonValue, finishedAt: new Date() } });
  return fixed;
}

async function addLink(p: Loaded): Promise<boolean> {
  const common = { productId: p.id, asin: p.asin, marketplace: p.marketplace, status: "ACTIVE" as const, lastCheckedAt: new Date() };
  if (p.marketplace === FLIPKART_MARKETPLACE) {
    if (!p.detailPageUrl || inspectFlipkartUrl(p.detailPageUrl).pid !== p.asin) return false;
    const { affiliateId } = await getSettings("flipkart");
    const url = withAffid(p.detailPageUrl, affiliateId);
    const trackingTag = inspectFlipkartUrl(url).affid;
    const state = routedLinkStatus({ marketplace: p.marketplace, url, trackingTag }, await getLinkRoutes());
    if (state.status !== "ACTIVE") return false;
    await db.affiliateLink.create({ data: { ...common, ...state, url, externalId: p.asin, trackingTag, isPrimary: false } });
    return true;
  }
  if (isMyntraLink(p)) {
    const { id, page } = inspectMyntraUrl(p.detailPageUrl ?? "");
    if (!page || id !== p.asin) return false;
    const state = routedLinkStatus({ marketplace: p.marketplace, url: page }, await getLinkRoutes());
    if (state.status !== "ACTIVE") return false;
    await db.affiliateLink.create({ data: { ...common, ...state, url: page, externalId: id, isPrimary: false } });
    return true;
  }
  const { partnerTag } = await getSettings("amazon");
  if (!partnerTag) return false;
  await db.affiliateLink.create({ data: { ...common, url: buildAffiliateUrl(getMarketplace(p.marketplace), p.asin, partnerTag), trackingTag: partnerTag, isPrimary: true } });
  return true;
}

async function addDetails(p: Loaded, opts: { webSearch: boolean; maySpend: () => Promise<void> }, output: FillOutput): Promise<string[]> {
  const flipkart = p.marketplace === FLIPKART_MARKETPLACE;
  const myntra = isMyntraLink(p);
  const noName = NO_NAME.test(p.title);
  const setName = (title: string) => db.product.update({ where: { id: p.id }, data: { title: title.slice(0, 200) } });
  const filled = async (source: string) => {
    const now = await load(p.id);
    return [
      ...(noName && !NO_NAME.test(now.title) ? [`Name read from ${source}`] : []),
      ...(!p._count.images && now._count.images ? [`Picture taken from ${source}`] : []),
      ...(now.sourceFeatures.length + now._count.specifications > p.sourceFeatures.length + p._count.specifications ? [`Details taken from ${source}`] : []),
    ];
  };

  if (!flipkart && !myntra && !missingConfig(await getCreatorsConfig()).length) {
    const item = (await getItems([p.asin], { language: p.language === "hi" ? "hi" : "en" }).catch(() => null))?.items.find((i) => i.asin === p.asin);
    if (item) {
      const mapped = mapCreatorsItem(item);
      await applyApiData(p.id, mapped, item);
      if (noName && mapped.title) await setName(mapped.title);
      Object.assign(output, { listing: mapped.title ?? undefined, source: "api" });
      return filled("the Amazon API");
    }
  }

  const page = !p.detailPageUrl ? null : flipkart ? flipkartPageUrl(p.detailPageUrl) : myntra ? inspectMyntraUrl(p.detailPageUrl).page : null;
  const research = opts.webSearch && !noName && p.sourceFeatures.length + p._count.specifications < FEW_FACTS;
  if (research) await opts.maySpend();
  const { manual } = await autoFillDetails(
    {
      store: flipkart ? "Flipkart" : myntra ? "Myntra" : "Amazon",
      id: p.asin,
      read: async () => {
        if (!flipkart && !myntra) return parseAmazonProductHtml(await fetchAmazonProductHtml(getMarketplace(p.marketplace).host, p.asin));
        if (!page) throw new Error("The link does not lead to a product page.");
        if (myntra) return parseMyntraProductHtml(await fetchMyntraHtml(page));
        return parseFlipkartProductHtml(await fetchFlipkartHtml(page), p.asin);
      },
    },
    // The category is chosen below, where AI can help.
    { title: noName ? "" : p.title, categoryId: p.primaryCategoryId ?? undefined, auto: { research } },
  );
  const source = manual.auto?.source;
  if (!source || (source === "title" && noName)) return [];
  const fromStore = source === "amazon" || source === "flipkart" || source === "myntra";
  if (fromStore) output.listing = manual.title;
  output.source = source;
  if (noName && fromStore && manual.title) await setName(manual.title);
  await db.product.update({
    where: { id: p.id },
    data: {
      ...(p.brand || !manual.brand ? {} : { brand: manual.brand }),
      ...(p.sourceFeatures.length || !manual.features?.length ? {} : { sourceFeatures: manual.features }),
    },
  });
  await applyManualMedia(p.id, { ...manual, imageAlt: undefined, title: noName ? manual.title : p.title });
  return filled(fromStore ? "the store page" : source === "web" ? "web research" : "the product's name");
}

async function addCategory(p: Loaded, maySpend: () => Promise<void>): Promise<string | null> {
  if (NO_NAME.test(p.title)) return null;
  // Words in the name are free to compare; AI is asked only when they say nothing.
  const id = await suggestCategoryId({ text: p.title });
  if (id) {
    await db.product.update({ where: { id: p.id }, data: { primaryCategoryId: id } });
    await db.productCategory.upsert({ where: { productId_categoryId: { productId: p.id, categoryId: id } }, create: { productId: p.id, categoryId: id }, update: {} });
    return (await db.category.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
  }
  await maySpend();
  // Picks the best category, or creates one when none fits.
  const said = await verifyCategory(p.id);
  return said ? said.replace(/^Category set to /, "") : null;
}
