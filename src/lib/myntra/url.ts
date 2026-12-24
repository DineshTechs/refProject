/**
 * Myntra links. A Myntra link is stored as an AffiliateLink with marketplace
 * "MYNTRA", always as the plain product page: Myntra has no public affiliate
 * parameter, so attribution is added when a visitor clicks (see lib/affiliate/route).
 */

export const MYNTRA_MARKETPLACE = "MYNTRA";
export const MYNTRA_HOSTS = ["myntra.com", "www.myntra.com", "m.myntra.com"];
/** Links shared from the Myntra app; the product id can't be read from them. */
export const MYNTRA_SHORT_HOSTS = ["myntr.it"];

export const MYNTRA_ID_RE = /^\d{4,12}$/;

export function isMyntraLink(l: { marketplace: string }) {
  return l.marketplace === MYNTRA_MARKETPLACE;
}

function parse(raw: string): URL | null {
  try {
    const input = raw.trim();
    return new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
}

/** True when the URL's host is Myntra (full or short link), https only. */
export function isMyntraHost(raw: string): boolean {
  const u = parse(raw);
  if (!u || u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  return MYNTRA_HOSTS.includes(host) || MYNTRA_SHORT_HOSTS.includes(host);
}

export type MyntraUrlInfo = {
  valid: boolean;
  error?: string;
  /** Myntra's product (style) id, the number near the end of a product link. */
  id: string | null;
  /** The product page without tracking, size or app-only parts. */
  page: string | null;
  isShortLink: boolean;
};

/** Checks a Myntra product link without fetching it. */
export function inspectMyntraUrl(raw: string): MyntraUrlInfo {
  const u = parse(raw);
  const none = { id: null, page: null, isShortLink: false };
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) return { valid: false, error: "Not a valid URL.", ...none };
  if (u.username || u.password || u.port) return { valid: false, error: "Not a valid Myntra URL.", ...none };
  const host = u.hostname.toLowerCase();
  if (MYNTRA_SHORT_HOSTS.includes(host)) return { valid: true, id: null, page: null, isShortLink: true };
  if (!MYNTRA_HOSTS.includes(host)) return { valid: false, error: "Only myntra.com links are supported.", ...none };
  // /tshirts/roadster/roadster-men-navy-tshirt/12345678/buy, or just /12345678
  const m = u.pathname.match(/^(\/(?:[^/]+\/){0,4})(\d{4,12})(\/buy)?\/?$/);
  if (!m) return { valid: false, error: "Use a Myntra product page link (it has the product number near the end, like /12345678/buy).", ...none };
  return { valid: true, id: m[2], page: `https://www.myntra.com${m[1]}${m[2]}${m[1] === "/" ? "" : "/buy"}`, isShortLink: false };
}

/** The product's name as written in its link, for when the page can't be read. */
export function myntraNameFromUrl(raw: string): string | null {
  const page = inspectMyntraUrl(raw).page;
  const parts = page ? new URL(page).pathname.split("/").filter(Boolean) : [];
  // [category, brand, name, id, "buy"]
  if (parts.length !== 5) return null;
  let slug = parts[2];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // keep as written
  }
  const name = slug.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
  return name.length >= 8 ? name.replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase()).slice(0, 200) : null;
}
