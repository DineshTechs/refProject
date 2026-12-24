import "server-only";
import type { z } from "zod";
import { audit } from "@/lib/audit";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { db } from "@/lib/db";
import { flipkartConfigured, searchFlipkartApi } from "@/lib/flipkart/api";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import type { ImportItem } from "@/lib/import/types";
import { enqueueImport } from "@/lib/jobs/queue";
import { rateLimit } from "@/lib/rate-limit";
import type { ListItem, PriceRange } from "@/lib/scraper/amazon-list";
import { fetchAmazonListHtml, ScrapeBlockedError } from "@/lib/scraper/amazon-page";
import { flipkartKeyword } from "@/lib/scraper/flipkart-list";
import { fetchFlipkartHtml } from "@/lib/scraper/flipkart-page";
import { fetchMyntraHtml } from "@/lib/scraper/myntra-page";
import { withinBudget } from "@/lib/scraper/list-prices";
import type { listItemSchema } from "@/lib/scraper/query-schema";
import { STORES, storeListUrl, type Store, type StoreQuery } from "@/lib/scraper/stores";
import { getSettings } from "@/lib/settings";

const FETCH: Record<Store, (url: string) => Promise<string>> = { amazon: fetchAmazonListHtml, flipkart: fetchFlipkartHtml, myntra: fetchMyntraHtml };

/** Too many requests to a store in a short time; try again in a minute. */
export class FindLimitError extends Error {}

export type FindResult =
  | { items: ListItem[]; found: number; existing: number; url: string; error?: undefined }
  | { blocked: boolean; error: string; url: string; items?: undefined };

/** The marketplace code products of a store are saved under. */
export async function marketplaceOf(store: Store): Promise<string> {
  if (store === "myntra") return MYNTRA_MARKETPLACE;
  return store === "flipkart" ? FLIPKART_MARKETPLACE : getMarketplace((await getSettings("amazon")).marketplace).code;
}

/** Which of these store products the site already has. A product can also carry other stores' links. */
export async function onSite(marketplace: string, ids: string[]): Promise<Set<string>> {
  const [products, links] = await Promise.all([
    db.product.findMany({ where: { marketplace, asin: { in: ids } }, select: { asin: true } }),
    marketplace === FLIPKART_MARKETPLACE || marketplace === MYNTRA_MARKETPLACE ? db.affiliateLink.findMany({ where: { marketplace, externalId: { in: ids } }, select: { externalId: true } }) : [],
  ]);
  return new Set([...products.map((p) => p.asin), ...links.flatMap((l) => (l.externalId ? [l.externalId] : []))]);
}

/** Flipkart's official search, for when its pages are blocked. Empty when the API is not set up or fails. */
async function flipkartApiSearch(keyword: string, price?: PriceRange): Promise<ListItem[]> {
  if (!(await flipkartConfigured())) return [];
  return searchFlipkartApi(keyword, price).catch(() => []);
}

/**
 * Products for a category, keyword or trend from the store's own list pages,
 * leaving out those already on the site unless `keepExisting` is set. `pasted`
 * holds products read in the browser from a copied store page, for when the
 * store blocks the server.
 */
export async function findProducts(search: StoreQuery, limit: number, adminId: string, pasted?: ListItem[], opts: { keepExisting?: boolean } = {}): Promise<FindResult> {
  const price = search.query.kind === "search" ? search.query.price : undefined;
  const marketplace = getMarketplace((await getSettings("amazon")).marketplace);
  const code = await marketplaceOf(search.store);
  const { label, parseList, pages } = STORES[search.store];
  const url = storeListUrl(search, marketplace.host);

  const seen = new Set<string>();
  const items: ListItem[] = [];
  let existing = 0;
  /** Adds the new products of a page; returns how many products it had that were not seen before. */
  const collect = async (list: ListItem[]) => {
    const fresh = list.filter((i) => !seen.has(i.asin) && seen.add(i.asin));
    const known = await onSite(code, fresh.map((i) => i.asin));
    existing += known.size;
    items.push(...fresh.filter((i) => opts.keepExisting || !known.has(i.asin)));
    return fresh.length;
  };

  if (pasted) {
    await collect(pasted);
  } else {
    // Requests come from the server's address, so keep them few to avoid getting it blocked.
    const mine = await rateLimit(`scrape:${adminId}`, 6, 60);
    const all = await rateLimit("scrape:all", 30, 600);
    if (!mine.ok || !all.ok) throw new FindLimitError(`Too many searches in a short time. Wait a minute so ${label} doesn't block the server.`);
    try {
      for (let page = 1; page <= pages && items.length < limit; page++) {
        const pageUrl = storeListUrl(search, marketplace.host, page);
        const html = await FETCH[search.store](pageUrl);
        const list = parseList(html);
        if (!(await collect(price ? withinBudget(list, html, price.max) : list))) break;
      }
    } catch (e) {
      if (search.store === "flipkart" && !seen.size) await collect(await flipkartApiSearch(flipkartKeyword(search.query), price));
      // Products from earlier pages (or the API) are still good.
      if (!seen.size) return { blocked: e instanceof ScrapeBlockedError, error: (e as Error).message, url };
    }
    // A page without a single product is a robot check or a layout this cannot read; copying the page covers both.
    if (!seen.size) return { blocked: true, error: `${label}'s page came back without any products.`, url };
  }
  return { items: items.slice(0, limit), found: seen.size, existing, url };
}

/** Queues found products. The import pipeline then collects details, writes the content and fixes the SEO. */
export async function importFoundProducts(
  items: z.infer<typeof listItemSchema>[],
  opts: { mode: "DRAFT" | "PUBLISH"; categoryId?: string; research: boolean; adminId: string },
): Promise<ImportItem[]> {
  const { mode, categoryId, research, adminId } = opts;
  const results: ImportItem[] = [];
  for (const i of items) {
    try {
      const { job, duplicateOf, existingProductId } = await enqueueImport({
        input: "url" in i ? i.url : i.asin,
        publishMode: mode,
        adminId,
        manual: { title: i.title, images: i.image ? [i.image] : [], features: "features" in i ? i.features : undefined, categoryId, auto: { research } },
      });
      results.push({
        input: i.title,
        asin: i.asin,
        jobId: job.id,
        result: duplicateOf ? "already-importing" : existingProductId ? "refreshing" : "queued",
        productId: existingProductId,
      });
    } catch (e) {
      results.push({ input: i.title, asin: i.asin, result: "invalid", error: (e as Error).message });
    }
  }
  const queued = results.filter((r) => r.result === "queued" || r.result === "refreshing").length;
  await audit({ adminId, action: "import.ai_scraper", entityType: "ImportJob", details: { items: items.length, queued, mode, research } });
  return results;
}
