import "server-only";
import { db } from "@/lib/db";
import { getSecret, getSettings } from "@/lib/settings";
import type { ListItem, PriceRange } from "@/lib/scraper/amazon-list";
import { flipkartImage } from "@/lib/scraper/flipkart-page";
import { FLIPKART_MARKETPLACE, flipkartPageUrl, inspectFlipkartUrl } from "./url";

/**
 * Flipkart Affiliate API (affiliate-api.flipkart.net). Prices shown on the
 * site come only from this API, with the time they were fetched; prices
 * are never scraped.
 */

const API_BASE = "https://affiliate-api.flipkart.net/affiliate/1.0";

export class FlipkartApiError extends Error {
  constructor(
    message: string,
    public kind: "NOT_CONFIGURED" | "NOT_FOUND" | "HTTP" | "NETWORK",
  ) {
    super(message);
    this.name = "FlipkartApiError";
  }
}

type Money = { amount?: number; currency?: string } | null | undefined;

export type FlipkartOffer = {
  pid: string;
  title: string | null;
  productUrl: string | null;
  priceAmount: number | null;
  priceCurrency: string;
  priceDisplay: string | null;
  mrpDisplay: string | null;
  inStock: boolean | null;
};

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** Maps a Product API response (v1.1.0, productBaseInfoV1) to the offer we store. */
export function mapFlipkartProduct(pid: string, body: unknown): FlipkartOffer | null {
  const info = (body as { productBaseInfoV1?: Record<string, unknown> } | null)?.productBaseInfoV1;
  if (!info) return null;
  const special = info.flipkartSpecialPrice as Money;
  const selling = info.flipkartSellingPrice as Money;
  const mrp = info.maximumRetailPrice as Money;
  const price = [special, selling].find((m) => typeof m?.amount === "number" && m.amount > 0);
  const priceAmount = price?.amount ?? null;
  const mrpAmount = typeof mrp?.amount === "number" && mrp.amount > 0 ? mrp.amount : null;
  return {
    pid,
    title: typeof info.title === "string" ? info.title : null,
    productUrl: typeof info.productUrl === "string" ? info.productUrl : null,
    priceAmount,
    priceCurrency: price?.currency ?? "INR",
    priceDisplay: priceAmount !== null ? formatInr(priceAmount) : null,
    mrpDisplay: mrpAmount !== null && priceAmount !== null && mrpAmount > priceAmount ? formatInr(mrpAmount) : null,
    inStock: typeof info.inStock === "boolean" ? info.inStock : null,
  };
}

async function credentials() {
  const [s, token] = await Promise.all([getSettings("flipkart"), getSecret("flipkart", "apiToken")]);
  return { settings: s, token, ready: s.enabled && !!s.affiliateId && !!token };
}

export async function flipkartConfigured() {
  return (await credentials()).ready;
}

async function callApi(path: string): Promise<unknown> {
  const { settings, token, ready } = await credentials();
  if (!ready) throw new FlipkartApiError("Add your Flipkart affiliate ID and API token in Flipkart Settings first.", "NOT_CONFIGURED");
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/${path}`, {
      headers: { "Fk-Affiliate-Id": settings.affiliateId, "Fk-Affiliate-Token": token, accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new FlipkartApiError(`Could not reach the Flipkart API: ${(e as Error).message}`, "NETWORK");
  }
  if (res.status === 404 || res.status === 410) throw new FlipkartApiError("Flipkart has no product with this id.", "NOT_FOUND");
  if (!res.ok) {
    throw new FlipkartApiError(
      res.status === 401 || res.status === 403 ? "Flipkart rejected the affiliate ID or token." : `Flipkart API error ${res.status}.`,
      "HTTP",
    );
  }
  return res.json().catch(() => null);
}

/** Raw Product API response for one Flipkart product id (pid). */
export async function fetchFlipkartProduct(pid: string): Promise<unknown> {
  const body = await callApi(`product.json?id=${encodeURIComponent(pid)}`);
  if (!body || !(body as { productBaseInfoV1?: unknown }).productBaseInfoV1) throw new FlipkartApiError("Flipkart returned no product data.", "NOT_FOUND");
  return body;
}

/** The Search API gives at most 10 products, in Flipkart's own order. */
export async function searchFlipkartApi(query: string, price?: PriceRange): Promise<ListItem[]> {
  return mapFlipkartSearch(await callApi(`search.json?${new URLSearchParams({ query, resultCount: "10" })}`), price);
}

/**
 * Maps a Search API response. The list is documented as productInfoList, but is also seen as products.
 * With a price range, only products whose API price is inside it are kept.
 */
export function mapFlipkartSearch(body: unknown, price?: PriceRange): ListItem[] {
  const b = (body ?? {}) as { productInfoList?: unknown; products?: unknown };
  const rows = Array.isArray(b.productInfoList) ? b.productInfoList : Array.isArray(b.products) ? b.products : [];
  const items: ListItem[] = [];
  for (const row of rows) {
    const info = (row as { productBaseInfoV1?: Record<string, unknown> } | null)?.productBaseInfoV1;
    const link = str(info?.productUrl);
    const pid = link ? inspectFlipkartUrl(link).pid : null;
    const url = link ? flipkartPageUrl(link) : null;
    const { title, images, keySpecs } = mapFlipkartDetails(row);
    if (!pid || !url || !title || items.some((i) => i.asin === pid)) continue;
    if (price) {
      const amount = mapFlipkartProduct(pid, row)?.priceAmount;
      if (amount == null || amount < price.min || amount > price.max) continue;
    }
    const image = flipkartImage(images[0]);
    items.push({ asin: pid, title: title.slice(0, 250), image, url, features: keySpecs.map((k) => k.slice(0, 300)).slice(0, 10) });
  }
  return items;
}

/** Looks up one product by its Flipkart product id (pid). */
export async function getFlipkartProduct(pid: string): Promise<FlipkartOffer> {
  const offer = mapFlipkartProduct(pid, await fetchFlipkartProduct(pid));
  if (!offer) throw new FlipkartApiError("Flipkart returned no product data.", "NOT_FOUND");
  return offer;
}

export type FlipkartDetails = {
  title: string | null;
  brand: string | null;
  description: string | null;
  images: string[];
  keySpecs: string[];
  specs: { group: string | null; name: string; value: string }[];
  categoryPath: string[];
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Product facts from a Product API response, for importing a product from Flipkart. */
export function mapFlipkartDetails(body: unknown): FlipkartDetails {
  const b = (body ?? {}) as { productBaseInfoV1?: Record<string, unknown>; categorySpecificInfoV1?: Record<string, unknown> };
  const info = b.productBaseInfoV1 ?? {};
  const cat = b.categorySpecificInfoV1 ?? {};
  const imgs = (info.imageUrls ?? {}) as Record<string, unknown>;
  const best = ["800x800", "unknown", "400x400", "200x200"].map((k) => str(imgs[k])).find(Boolean);
  const images = [best, ...Object.values(imgs).map(str)]
    .filter((u): u is string => !!u && u.startsWith("https://"))
    .filter((u, i, a) => a.indexOf(u) === i)
    .slice(0, 1);
  const specs: FlipkartDetails["specs"] = [];
  const seen = new Set<string>();
  for (const group of (Array.isArray(cat.specificationList) ? cat.specificationList : []) as { key?: unknown; values?: unknown }[]) {
    for (const row of (Array.isArray(group.values) ? group.values : []) as { key?: unknown; value?: unknown }[]) {
      const name = str(row.key);
      const value = Array.isArray(row.value) ? row.value.map(str).filter(Boolean).join(", ") : str(row.value);
      if (!name || !value || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      specs.push({ group: str(group.key), name: name.slice(0, 120), value: value.slice(0, 500) });
    }
  }
  const keySpecs = (Array.isArray(cat.keySpecs) ? cat.keySpecs : []).map(str).filter((x): x is string => !!x).slice(0, 15);
  const categoryPath = (str(info.categoryPath) ?? "")
    .split(">")
    .map((x) => x.trim())
    .filter(Boolean);
  return {
    title: str(info.title),
    brand: str(info.productBrand),
    description: str(info.productDescription),
    images,
    keySpecs,
    specs: specs.slice(0, 80),
    categoryPath,
  };
}

/** Fetches the latest Flipkart price for one stored link and saves it. */
export async function refreshFlipkartLink(link: { id: string; externalId: string | null }) {
  if (!link.externalId) throw new FlipkartApiError("This Flipkart link has no product id (short links can't be priced). Use the full product page link.", "NOT_FOUND");
  try {
    const o = await getFlipkartProduct(link.externalId);
    await db.affiliateLink.update({
      where: { id: link.id },
      data: {
        priceAmount: o.priceAmount,
        priceCurrency: o.priceCurrency,
        priceDisplay: o.priceDisplay,
        mrpDisplay: o.mrpDisplay,
        inStock: o.inStock,
        offerFetchedAt: o.priceDisplay ? new Date() : null,
      },
    });
    // Flipkart found the product again: clear an earlier "no product" mark.
    await db.affiliateLink.updateMany({
      where: { id: link.id, status: "BROKEN", statusNote: { contains: "no product", mode: "insensitive" } },
      data: { status: "UNCHECKED", statusNote: null },
    });
    return o;
  } catch (e) {
    if (e instanceof FlipkartApiError && e.kind === "NOT_FOUND") {
      await db.affiliateLink.update({
        where: { id: link.id },
        data: { status: "BROKEN", statusNote: e.message, offerFetchedAt: null, priceDisplay: null, priceAmount: null, lastCheckedAt: new Date() },
      });
    }
    throw e;
  }
}

/** Refreshes Flipkart prices older than half the display window (worker + admin button). */
export async function refreshStaleFlipkartOffers(limit = 50) {
  const { settings, ready } = await credentials();
  if (!ready) return { checked: 0, refreshed: 0, errors: [] as string[] };
  const before = new Date(Date.now() - (settings.priceCacheHours * 3_600_000) / 2);
  const links = await db.affiliateLink.findMany({
    where: {
      marketplace: FLIPKART_MARKETPLACE,
      externalId: { not: null },
      status: { not: "BROKEN" },
      product: { status: "PUBLISHED" },
      OR: [{ offerFetchedAt: null }, { offerFetchedAt: { isSet: false } }, { offerFetchedAt: { lt: before } }],
    },
    orderBy: { offerFetchedAt: "asc" },
    take: limit,
    select: { id: true, externalId: true },
  });
  let refreshed = 0;
  const errors: string[] = [];
  for (const l of links) {
    try {
      await refreshFlipkartLink(l);
      refreshed++;
    } catch (e) {
      errors.push((e as Error).message);
      if (e instanceof FlipkartApiError && (e.kind === "NOT_CONFIGURED" || e.kind === "HTTP")) break;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return { checked: links.length, refreshed, errors };
}

/** True while a Flipkart price may be shown. */
export function flipkartOfferFresh(at: Date | null | undefined, hours: number) {
  return !!at && Date.now() - at.getTime() <= hours * 3_600_000;
}
