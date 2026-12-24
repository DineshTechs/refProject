import { z } from "zod";
import { db } from "@/lib/db";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { AmazonUrlError, parseAmazonInput, resolveShortUrl } from "@/lib/amazon/url";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { fetchFlipkartProduct, flipkartConfigured, mapFlipkartDetails } from "@/lib/flipkart/api";
import { FlipkartImportError, resolveFlipkartShortUrl } from "@/lib/flipkart/import";
import { FLIPKART_MARKETPLACE, flipkartPageUrl, inspectFlipkartUrl, isFlipkartHost } from "@/lib/flipkart/url";
import { MyntraImportError, resolveMyntraShortUrl } from "@/lib/myntra/import";
import { inspectMyntraUrl, isMyntraHost, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { fetchMyntraHtml, isMyntraHtml, parseMyntraProductHtml } from "@/lib/scraper/myntra-page";
import { fetchAmazonProductHtml, parseAmazonProductHtml, ScrapeBlockedError, type ScrapedProduct } from "@/lib/scraper/amazon-page";
import { fetchFlipkartHtml, flipkartUrlOf, isFlipkartHtml, parseFlipkartProductHtml } from "@/lib/scraper/flipkart-page";

const schema = z.object({
  input: z.string().trim().max(2048).default(""),
  /** Page source pasted by the admin (fallback when the store blocks the server). */
  html: z.string().max(5_000_000).optional(),
});

function readFailed(e: unknown) {
  if (e instanceof ScrapeBlockedError) {
    return json({ blocked: true, error: `${e.message} Open the product page in your browser, press Ctrl+U, copy everything and paste it in "Page source".` });
  }
  return apiError((e as Error).message, 502);
}

/** Details of one Flipkart product, or null when the official API is not set up or does not have it. */
async function fromFlipkartApi(pid: string): Promise<ScrapedProduct | null> {
  if (!(await flipkartConfigured())) return null;
  try {
    const d = mapFlipkartDetails(await fetchFlipkartProduct(pid));
    return { ...d, asin: pid, features: d.keySpecs, specs: d.specs.map(({ name, value }) => ({ name, value })), breadcrumb: d.categoryPath };
  } catch {
    return null;
  }
}

async function scrapeFlipkart(input: string, html: string | null) {
  let link = input;
  if (input && inspectFlipkartUrl(input).isShortLink) {
    try {
      link = await resolveFlipkartShortUrl(input);
    } catch (e) {
      if (e instanceof FlipkartImportError) return apiError(e.message, 422);
      throw e;
    }
  }
  const linkPid = link ? inspectFlipkartUrl(link).pid : null;
  const linkPage = link ? flipkartPageUrl(link) : null;
  if (link && !linkPage) return apiError("Use a Flipkart product page link (it has /p/ in it).", 422);

  let product = !html && linkPid ? await fromFlipkartApi(linkPid) : null;
  const source = html ? "pasted" : product ? "api" : "fetched";
  if (!product) {
    try {
      product = parseFlipkartProductHtml(html ?? (await fetchFlipkartHtml(linkPage!)), linkPid);
    } catch (e) {
      return readFailed(e);
    }
  }
  if (html && linkPid && product.asin && product.asin !== linkPid) {
    return apiError(`The pasted page is for Flipkart product ${product.asin}, but the link is for ${linkPid}.`);
  }
  const pid = linkPid ?? product.asin;
  if (!pid) return apiError("Couldn't find the product's id in the page. Paste the product link too (it has pid= in it).");
  if (!product.title) return apiError("No product title found on that page. Is it a product page?", 422);

  // The link as given keeps its attribution. One without a product id gets it from the page.
  const page = linkPage ?? (html ? flipkartUrlOf(html) : null);
  if (!page) return apiError("Paste the product link too: the page source doesn't say where it is from.");
  const productUrl = linkPid ? input : `${page.split("?")[0]}?pid=${pid}`;

  const [own, owner, categoryId] = await Promise.all([
    db.product.findUnique({ where: { asin_marketplace: { asin: pid, marketplace: FLIPKART_MARKETPLACE } }, select: { id: true, title: true } }),
    db.affiliateLink.findFirst({ where: { marketplace: FLIPKART_MARKETPLACE, externalId: pid }, select: { product: { select: { id: true, title: true } } } }),
    suggestCategoryId({ text: [product.title, ...product.breadcrumb, ...product.features.slice(0, 3)].join(" ") }),
  ]);
  return json({
    store: "Flipkart",
    asin: pid,
    marketplace: FLIPKART_MARKETPLACE,
    productUrl,
    source,
    product,
    suggestedCategoryId: categoryId,
    existingProduct: own ?? owner?.product ?? null,
  });
}

async function scrapeMyntra(input: string, html: string | null) {
  let link = inspectMyntraUrl(input);
  if (input && link.isShortLink) {
    try {
      link = inspectMyntraUrl(await resolveMyntraShortUrl(input));
    } catch (e) {
      if (e instanceof MyntraImportError) return apiError(e.message, 422);
      throw e;
    }
  }
  if (input && !link.page) return apiError(link.error ?? "Use a Myntra product page link.", 422);

  let product;
  try {
    product = parseMyntraProductHtml(html ?? (await fetchMyntraHtml(link.page!)));
  } catch (e) {
    return readFailed(e);
  }
  if (link.id && product.asin && product.asin !== link.id) {
    return apiError(`The page is for Myntra product ${product.asin}, but the link is for ${link.id}.`);
  }
  const { page, ...details } = product;
  const id = link.id ?? details.asin;
  if (!id) return apiError("Couldn't find the product's number in the page. Paste the product link too.");
  if (!details.title) return apiError("No product title found on that page. Is it a product page?", 422);

  const [own, owner, categoryId] = await Promise.all([
    db.product.findUnique({ where: { asin_marketplace: { asin: id, marketplace: MYNTRA_MARKETPLACE } }, select: { id: true, title: true } }),
    db.affiliateLink.findFirst({ where: { marketplace: MYNTRA_MARKETPLACE, externalId: id }, select: { product: { select: { id: true, title: true } } } }),
    suggestCategoryId({ text: [details.title, ...details.breadcrumb, ...details.features.slice(0, 3)].join(" ") }),
  ]);
  return json({
    store: "Myntra",
    asin: id,
    marketplace: MYNTRA_MARKETPLACE,
    productUrl: link.page ?? page ?? `https://www.myntra.com/${id}`,
    source: html ? "pasted" : "fetched",
    product: details,
    suggestedCategoryId: categoryId,
    existingProduct: own ?? owner?.product ?? null,
  });
}

/**
 * POST /api/admin/scraper — reads product details (title, brand, bullets,
 * description, images, specs; never the price) from an Amazon India,
 * Flipkart or Myntra product page, either fetched by the server or pasted as page source. Nothing is
 * saved here: the admin reviews the result and imports it as manual details.
 */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const parsed = schema.safeParse(await readJson(req, 5_200_000));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { html } = parsed.data;
  const input = parsed.data.input.replace(/^http:/i, "https:");
  const pasted = !!html?.trim();

  // Fetching hits the store from the server's IP, so keep it slow to avoid getting blocked.
  if (!pasted) {
    const mine = await rateLimit(`scrape:${admin.id}`, 6, 60);
    const all = await rateLimit("scrape:all", 30, 600);
    if (!mine.ok || !all.ok) return apiError("Too many scrapes in a short time. Wait a minute so the store doesn't block the server.", 429);
  }

  if (input ? isFlipkartHost(input) : pasted && isFlipkartHtml(html!)) return scrapeFlipkart(input, pasted ? html! : null);

  if (input ? isMyntraHost(input) : pasted && isMyntraHtml(html!)) return scrapeMyntra(input, pasted ? html! : null);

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
    return apiError("Paste an Amazon India, Flipkart or Myntra product link.");
  }

  let scraped;
  try {
    const page = pasted ? html! : await fetchAmazonProductHtml(marketplace.host, asin!);
    scraped = parseAmazonProductHtml(page);
  } catch (e) {
    return readFailed(e);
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
    store: "Amazon",
    asin,
    marketplace: marketplace.code,
    productUrl: productUrl ?? `https://${marketplace.host}/dp/${asin}`,
    source: pasted ? "pasted" : "fetched",
    product: scraped,
    suggestedCategoryId: categoryId,
    existingProduct: existing,
  });
}, "products");
