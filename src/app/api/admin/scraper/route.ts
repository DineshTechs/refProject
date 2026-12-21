import { z } from "zod";
import { db } from "@/lib/db";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { AmazonUrlError, parseAmazonInput, resolveShortUrl } from "@/lib/amazon/url";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { fetchAmazonProductHtml, parseAmazonProductHtml, ScrapeBlockedError } from "@/lib/scraper/amazon-page";

const schema = z.object({
  input: z.string().trim().max(2048).default(""),
  /** Page source pasted by the admin (fallback when Amazon blocks the server). */
  html: z.string().max(5_000_000).optional(),
});

/**
 * POST /api/admin/scraper — reads product details (title, brand, bullets,
 * description, images, specs; never the price) from an Amazon India product
 * page, either fetched by the server or pasted as page source. Nothing is
 * saved here: the admin reviews the result and imports it as manual details.
 */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const parsed = schema.safeParse(await readJson(req, 5_200_000));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { input, html } = parsed.data;
  const pasted = !!html?.trim();

  // Fetching hits Amazon from the server's IP, so keep it slow to avoid getting blocked.
  if (!pasted) {
    const mine = await rateLimit(`scrape:${admin.id}`, 6, 60);
    const all = await rateLimit("scrape:all", 30, 600);
    if (!mine.ok || !all.ok) return apiError("Too many scrapes in a short time. Wait a minute so Amazon doesn't block the server.", 429);
  }

  const amazon = await getSettings("amazon");
  let marketplace = getMarketplace(amazon.marketplace);
  let asin: string | null = null;
  let productUrl: string | null = null;
  if (input) {
    try {
      let p = parseAmazonInput(input);
      if (p.kind === "short-url") {
        const resolved = await resolveShortUrl(p.url);
        p = parseAmazonInput(resolved.toString());
        if (p.kind !== "product-url") throw new AmazonUrlError("Short link did not lead to a product.", "NO_ASIN");
        productUrl = input; // keep the short link: it carries the attribution
      } else if (p.kind === "product-url") {
        productUrl = p.url.toString();
      }
      asin = p.asin;
      if (p.kind === "product-url") marketplace = p.marketplace;
    } catch (e) {
      if (e instanceof AmazonUrlError) return apiError(e.message, 422);
      throw e;
    }
  } else if (!pasted) {
    return apiError("Paste an Amazon India product link or ASIN.");
  }

  let scraped;
  try {
    const page = pasted ? html! : await fetchAmazonProductHtml(marketplace.host, asin!);
    scraped = parseAmazonProductHtml(page);
  } catch (e) {
    if (e instanceof ScrapeBlockedError) {
      return json({ blocked: true, error: `${e.message} Open the product page in your browser, press Ctrl+U, copy everything and paste it in "Page source".` });
    }
    return apiError((e as Error).message, 502);
  }

  if (pasted && asin && scraped.asin && scraped.asin !== asin) {
    return apiError(`The pasted page is for ASIN ${scraped.asin}, but the link is for ${asin}.`);
  }
  asin = asin ?? scraped.asin;
  if (!asin) return apiError("Couldn't find the product's ASIN in the page. Paste the product link too.");
  if (!scraped.title) return apiError("No product title found on that page. Is it a product page?", 422);

  const [existing, categoryId] = await Promise.all([
    db.product.findUnique({ where: { asin_marketplace: { asin, marketplace: marketplace.code } }, select: { id: true, title: true } }),
    suggestCategoryId({ text: [scraped.title, ...scraped.breadcrumb, ...scraped.features.slice(0, 3)].join(" ") }),
  ]);

  return json({
    asin,
    marketplace: marketplace.code,
    productUrl: productUrl ?? `https://${marketplace.host}/dp/${asin}`,
    source: pasted ? "pasted" : "fetched",
    product: scraped,
    suggestedCategoryId: categoryId,
    existingProduct: existing,
  });
}, "products");
