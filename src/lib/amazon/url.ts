import {
  KNOWN_UNSUPPORTED_AMAZON_HOSTS,
  marketplaceForHost,
  SHORT_LINK_HOSTS,
  type Marketplace,
} from "@/lib/amazon/marketplaces";

export const ASIN_RE = /^[A-Z0-9]{10}$/;

export type ParsedAmazonInput =
  | {
      kind: "asin";
      asin: string;
    }
  | {
      kind: "product-url";
      asin: string;
      marketplace: Marketplace;
      url: URL;
      trackingTag: string | null;
    }
  | {
      kind: "short-url";
      url: URL;
    };

export class AmazonUrlError extends Error {
  constructor(
    message: string,
    public code: "INVALID_INPUT" | "UNSUPPORTED_HOST" | "UNSUPPORTED_MARKETPLACE" | "NO_ASIN" | "RESOLVE_FAILED",
  ) {
    super(message);
    this.name = "AmazonUrlError";
  }
}

const ASIN_PATH_PATTERNS = [
  /\/dp\/(?:product\/)?([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/product\/(?:glance\/)?([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/gp\/offer-listing\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/exec\/obidos\/(?:tg\/detail\/-\/|ASIN\/)([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/o\/ASIN\/([A-Z0-9]{10})(?:[/?#]|$)/i,
  /\/product-reviews\/([A-Z0-9]{10})(?:[/?#]|$)/i,
];

/** Extracts an ASIN from an Amazon product URL path or query string. */
export function extractAsinFromUrl(url: URL): string | null {
  for (const re of ASIN_PATH_PATTERNS) {
    const m = url.pathname.match(re);
    if (m) return m[1].toUpperCase();
  }
  const q = url.searchParams.get("asin") ?? url.searchParams.get("ASIN");
  if (q && ASIN_RE.test(q.toUpperCase())) return q.toUpperCase();
  return null;
}

/**
 * Parses admin input: a bare ASIN, an Amazon product/affiliate URL, or a
 * short link (which must be resolved separately with `resolveShortUrl`).
 */
export function parseAmazonInput(raw: string): ParsedAmazonInput {
  const input = raw.trim();
  if (!input) throw new AmazonUrlError("Enter an Amazon product URL, affiliate link or ASIN.", "INVALID_INPUT");
  if (input.length > 2048) throw new AmazonUrlError("The URL is too long.", "INVALID_INPUT");

  if (ASIN_RE.test(input.toUpperCase()) && !input.includes(".")) {
    return { kind: "asin", asin: input.toUpperCase() };
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    throw new AmazonUrlError("That doesn't look like a valid URL or ASIN.", "INVALID_INPUT");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AmazonUrlError("Only http(s) Amazon links are supported.", "INVALID_INPUT");
  }
  if (url.username || url.password || (url.port && url.port !== "443" && url.port !== "80")) {
    throw new AmazonUrlError("Links with credentials or custom ports are not allowed.", "INVALID_INPUT");
  }

  const host = url.hostname.toLowerCase();
  if (SHORT_LINK_HOSTS.includes(host)) {
    return { kind: "short-url", url };
  }

  const marketplace = marketplaceForHost(host);
  if (!marketplace) {
    if (KNOWN_UNSUPPORTED_AMAZON_HOSTS.test(host)) {
      throw new AmazonUrlError(
        `${host} is not enabled yet. Only Amazon India (amazon.in) is supported right now.`,
        "UNSUPPORTED_MARKETPLACE",
      );
    }
    throw new AmazonUrlError("Only Amazon links are accepted.", "UNSUPPORTED_HOST");
  }

  const asin = extractAsinFromUrl(url);
  if (!asin) {
    throw new AmazonUrlError(
      "Couldn't find a product ASIN in that link. Use the product page link (it contains /dp/XXXXXXXXXX).",
      "NO_ASIN",
    );
  }
  return { kind: "product-url", asin, marketplace, url, trackingTag: url.searchParams.get("tag") };
}

const ALLOWED_REDIRECT_HOSTS = new Set([
  ...SHORT_LINK_HOSTS,
  "amazon.in",
  "www.amazon.in",
  "m.amazon.in",
]);

/**
 * Resolves an Amazon short link (amzn.to etc.) by following HTTP redirects
 * manually. SSRF protection: only https, only allow-listed Amazon hosts at
 * every hop, no credentials/ports, limited hops, short timeout, and the
 * response body is never read.
 */
export async function resolveShortUrl(
  url: URL,
  fetchImpl: typeof fetch = fetch,
  maxHops = 5,
): Promise<URL> {
  let current = url;
  for (let hop = 0; hop <= maxHops; hop++) {
    const host = current.hostname.toLowerCase();
    if (!ALLOWED_REDIRECT_HOSTS.has(host)) {
      throw new AmazonUrlError(`Redirect to a non-Amazon host (${host}) was blocked.`, "RESOLVE_FAILED");
    }
    if (current.protocol !== "https:" || current.username || current.password || (current.port && current.port !== "443")) {
      throw new AmazonUrlError("Unsafe redirect target was blocked.", "RESOLVE_FAILED");
    }
    if (marketplaceForHost(host) && extractAsinFromUrl(current)) {
      return current;
    }
    let res: Response;
    try {
      res = await fetchImpl(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; AffiliateLinkResolver/1.0)" },
      });
    } catch {
      throw new AmazonUrlError("Couldn't reach the short link. Paste the full product URL instead.", "RESOLVE_FAILED");
    }
    // Never read the body: cancel to free the socket.
    await res.body?.cancel().catch(() => undefined);
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) {
      throw new AmazonUrlError("The short link did not redirect to an Amazon product.", "RESOLVE_FAILED");
    }
    try {
      current = new URL(location, current);
    } catch {
      throw new AmazonUrlError("The short link returned an invalid redirect.", "RESOLVE_FAILED");
    }
  }
  throw new AmazonUrlError("Too many redirects while resolving the short link.", "RESOLVE_FAILED");
}

/** Canonical product URL with the partner tag (used when no tagged link was supplied). */
export function buildAffiliateUrl(marketplace: Marketplace, asin: string, partnerTag: string | null): string {
  const u = new URL(`https://${marketplace.host}/dp/${asin}`);
  if (partnerTag) u.searchParams.set("tag", partnerTag);
  return u.toString();
}

/** Inspects an affiliate URL to report the tag and basic validity. */
export function inspectAffiliateUrl(raw: string): {
  valid: boolean;
  asin: string | null;
  tag: string | null;
  isShortLink: boolean;
  error?: string;
} {
  try {
    const parsed = parseAmazonInput(raw);
    if (parsed.kind === "short-url") return { valid: true, asin: null, tag: null, isShortLink: true };
    if (parsed.kind === "asin") return { valid: false, asin: parsed.asin, tag: null, isShortLink: false, error: "Not a URL" };
    return { valid: true, asin: parsed.asin, tag: parsed.trackingTag, isShortLink: false };
  } catch (e) {
    return { valid: false, asin: null, tag: null, isShortLink: false, error: (e as Error).message };
  }
}

export const PARTNER_TAG_RE = /^[a-zA-Z0-9][a-zA-Z0-9-]{1,62}$/;
