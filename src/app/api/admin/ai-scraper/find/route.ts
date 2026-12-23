import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { listPageUrl, parseAmazonList, type ListItem } from "@/lib/scraper/amazon-list";
import { fetchAmazonListHtml, ScrapeBlockedError } from "@/lib/scraper/amazon-page";
import { listItemSchema, listQuerySchema, MAX_AUTO_PRODUCTS } from "@/lib/scraper/query-schema";
import { getSettings } from "@/lib/settings";

const schema = z.object({
  query: listQuerySchema,
  limit: z.number().int().min(1).max(MAX_AUTO_PRODUCTS),
  /** Products read in the browser from a copied Amazon page, when Amazon blocks the server. */
  pasted: z.array(listItemSchema).max(300).optional(),
});

const MAX_PAGES = 3;

/**
 * POST /api/admin/ai-scraper/find — products for a category, keyword or trend,
 * from Amazon's own list pages, leaving out those already on the site.
 */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { query, limit, pasted } = parsed.data;
  const marketplace = getMarketplace((await getSettings("amazon")).marketplace);
  const url = listPageUrl(marketplace.host, query);

  const seen = new Set<string>();
  const items: ListItem[] = [];
  let existing = 0;
  /** Adds the new products of a page; returns how many products it had that were not seen before. */
  const collect = async (list: ListItem[]) => {
    const fresh = list.filter((i) => !seen.has(i.asin) && seen.add(i.asin));
    const known = new Set(
      (await db.product.findMany({ where: { marketplace: marketplace.code, asin: { in: fresh.map((i) => i.asin) } }, select: { asin: true } })).map((p) => p.asin),
    );
    existing += known.size;
    items.push(...fresh.filter((i) => !known.has(i.asin)));
    return fresh.length;
  };

  if (pasted) {
    await collect(pasted);
  } else {
    // Requests come from the server's address, so keep them few to avoid getting it blocked.
    const mine = await rateLimit(`scrape:${admin.id}`, 6, 60);
    const all = await rateLimit("scrape:all", 30, 600);
    if (!mine.ok || !all.ok) return apiError("Too many searches in a short time. Wait a minute so Amazon doesn't block the server.", 429);
    try {
      for (let page = 1; page <= MAX_PAGES && items.length < limit; page++) {
        if (!(await collect(parseAmazonList(await fetchAmazonListHtml(listPageUrl(marketplace.host, query, page)))))) break;
      }
    } catch (e) {
      // Products from earlier pages are still good.
      if (!items.length) return json({ blocked: e instanceof ScrapeBlockedError, error: (e as Error).message, url });
    }
    // A page without a single product is a robot check or a layout this cannot read; copying the page covers both.
    if (!seen.size) return json({ blocked: true, error: "Amazon's page came back without any products.", url });
  }
  return json({ items: items.slice(0, limit), found: seen.size, existing, url });
}, "products");
