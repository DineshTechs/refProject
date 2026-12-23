/**
 * Flipkart affiliate links. A Flipkart link is stored as an AffiliateLink with
 * marketplace "FLIPKART" next to the product's Amazon links, so a product page
 * can offer both stores and compare their prices.
 */

export const FLIPKART_MARKETPLACE = "FLIPKART";
export const FLIPKART_HOSTS = ["flipkart.com", "www.flipkart.com", "dl.flipkart.com"];
/** Short links whose product id cannot be read from the URL. */
export const FLIPKART_SHORT_HOSTS = ["fkrt.it"];

export const FLIPKART_PID_RE = /^[A-Z0-9]{16}$/;

export function isFlipkartLink(l: { marketplace: string }) {
  return l.marketplace === FLIPKART_MARKETPLACE;
}

/** Prisma filter for Amazon links only (every link has a marketplace). */
export const AMAZON_LINKS = { marketplace: { not: FLIPKART_MARKETPLACE } };

function parse(raw: string): URL | null {
  try {
    const input = raw.trim();
    return new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
}

/** True when the URL's host is Flipkart (full or short link), https only. */
export function isFlipkartHost(raw: string): boolean {
  const u = parse(raw);
  if (!u || u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  return FLIPKART_HOSTS.includes(host) || FLIPKART_SHORT_HOSTS.includes(host);
}

export type FlipkartUrlInfo = {
  valid: boolean;
  error?: string;
  pid: string | null;
  affid: string | null;
  isShortLink: boolean;
};

/** Checks a Flipkart product or affiliate URL without fetching it. */
export function inspectFlipkartUrl(raw: string): FlipkartUrlInfo {
  const u = parse(raw);
  const none = { pid: null, affid: null, isShortLink: false };
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) return { valid: false, error: "Not a valid URL.", ...none };
  if (u.username || u.password || u.port) return { valid: false, error: "Not a valid Flipkart URL.", ...none };
  const host = u.hostname.toLowerCase();
  if (FLIPKART_SHORT_HOSTS.includes(host) || (host === "dl.flipkart.com" && /^\/s\//.test(u.pathname))) {
    return { valid: true, pid: null, affid: u.searchParams.get("affid"), isShortLink: true };
  }
  if (!FLIPKART_HOSTS.includes(host)) return { valid: false, error: "Only flipkart.com links are supported.", ...none };
  const pid = (u.searchParams.get("pid") ?? "").toUpperCase();
  if (!FLIPKART_PID_RE.test(pid)) {
    return { valid: false, error: "Use a Flipkart product page link (it has ?pid= in it).", ...none };
  }
  return { valid: true, pid, affid: u.searchParams.get("affid") || null, isShortLink: false };
}

/**
 * Returns the link as an https URL carrying `affid`. An affid already in the
 * link is kept unchanged; one is only added when the link has none.
 */
export function withAffid(raw: string, affid: string): string {
  const u = parse(raw);
  if (!u) return raw;
  u.protocol = "https:";
  if (affid && !u.searchParams.get("affid")) u.searchParams.set("affid", affid);
  return u.toString();
}

/** The public product page of a Flipkart product link, without tracking or app-only parts. */
export function flipkartPageUrl(raw: string): string | null {
  const u = parse(raw);
  if (!u || !FLIPKART_HOSTS.includes(u.hostname.toLowerCase())) return null;
  const path = u.pathname.replace(/^\/dl(?=\/)/, "");
  if (!/\/p\/[^/]+/.test(path)) return null;
  const pid = (u.searchParams.get("pid") ?? "").toUpperCase();
  return `https://www.flipkart.com${path}${FLIPKART_PID_RE.test(pid) ? `?pid=${pid}` : ""}`;
}
