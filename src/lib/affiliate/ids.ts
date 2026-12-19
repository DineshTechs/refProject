/**
 * Affiliate IDs: Amazon Associates tracking tags (the `tag` URL parameter,
 * e.g. name-21) and Flipkart affiliate IDs (the `affid` URL parameter).
 * Pure helpers, no database access, so they can be unit tested.
 */
import { inspectAffiliateUrl, PARTNER_TAG_RE } from "@/lib/amazon/url";
import { FLIPKART_MARKETPLACE, inspectFlipkartUrl } from "@/lib/flipkart/url";

export const STORES = ["AMAZON", "FLIPKART"] as const;
export type Store = (typeof STORES)[number];

export const STORE_LABEL: Record<Store, string> = { AMAZON: "Amazon", FLIPKART: "Flipkart" };

export const FLIPKART_ID_RE = /^[A-Za-z0-9_.-]{2,64}$/;

/** Store of an AffiliateLink from its marketplace ("FLIPKART" or an Amazon marketplace code). */
export function storeOfMarketplace(marketplace: string): Store {
  return marketplace === FLIPKART_MARKETPLACE ? "FLIPKART" : "AMAZON";
}

/** A trimmed, valid ID for the store, or null. */
export function normalizeAffiliateId(store: Store, raw: string): string | null {
  const v = raw.trim();
  return (store === "AMAZON" ? PARTNER_TAG_RE : FLIPKART_ID_RE).test(v) ? v : null;
}

/** The affiliate ID carried by a link URL (null for none or short links). */
export function idFromUrl(store: Store, url: string): string | null {
  if (store === "FLIPKART") return inspectFlipkartUrl(url).affid;
  return inspectAffiliateUrl(url).tag;
}

export type RetagResult = { ok: true; url: string } | { ok: false; reason: "short-link" | "invalid" };

/**
 * Returns the link with its affiliate ID replaced by `id`, keeping the rest of
 * the URL. Short links (amzn.to, fkrt.it, dl.flipkart.com/s/) hide the real URL
 * and can't be edited here; the caller decides what to do with them.
 */
export function retagUrl(store: Store, url: string, id: string): RetagResult {
  if (store === "FLIPKART") {
    const f = inspectFlipkartUrl(url);
    if (!f.valid) return { ok: false, reason: "invalid" };
    if (f.isShortLink) return { ok: false, reason: "short-link" };
    const u = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);
    u.protocol = "https:";
    u.searchParams.set("affid", id);
    return { ok: true, url: u.toString() };
  }
  const a = inspectAffiliateUrl(url);
  if (!a.valid) return { ok: false, reason: "invalid" };
  if (a.isShortLink) return { ok: false, reason: "short-link" };
  const u = new URL(url);
  u.searchParams.set("tag", id);
  return { ok: true, url: u.toString() };
}

/** Case-insensitive key used to match IDs across links, clicks and settings. */
export const idKey = (store: Store, id: string | null) => `${store}:${(id ?? "").toLowerCase()}`;
