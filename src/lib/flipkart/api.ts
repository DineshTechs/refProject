import "server-only";
import { db } from "@/lib/db";
import { getSecret, getSettings } from "@/lib/settings";
import { FLIPKART_MARKETPLACE } from "./url";

/**
 * Flipkart Affiliate API (affiliate-api.flipkart.net). Prices shown on the
 * site come only from this API, with the time they were fetched; Flipkart
 * pages are never scraped.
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

/** Looks up one product by its Flipkart product id (pid). */
export async function getFlipkartProduct(pid: string): Promise<FlipkartOffer> {
  const { settings, token, ready } = await credentials();
  if (!ready) throw new FlipkartApiError("Add your Flipkart affiliate ID and API token in Flipkart Settings first.", "NOT_CONFIGURED");
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/product.json?id=${encodeURIComponent(pid)}`, {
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
  const offer = mapFlipkartProduct(pid, await res.json().catch(() => null));
  if (!offer) throw new FlipkartApiError("Flipkart returned no product data.", "NOT_FOUND");
  return offer;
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
