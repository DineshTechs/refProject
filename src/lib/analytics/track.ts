import "server-only";
import { hmac } from "@/lib/crypto";
import { deviceTypeFromUA, type RequestInfo } from "@/lib/request";

/**
 * Cookieless visitor id: an HMAC of IP + user agent + the current UTC day.
 * It changes daily, cannot be reversed, and is only used to count unique
 * visitors / clicks. No cookie or local identifier is stored.
 */
export function visitorHash(info: RequestInfo): string | null {
  if (!info.ip && !info.userAgent) return null;
  const day = new Date().toISOString().slice(0, 10);
  return hmac(`visitor|${day}|${info.ip ?? ""}|${info.userAgent ?? ""}`).slice(0, 32);
}

export function referrerHost(ref: string | null | undefined, ownHost?: string): string | null {
  if (!ref) return null;
  try {
    const h = new URL(ref).hostname.toLowerCase();
    return ownHost && h === ownHost ? null : h.slice(0, 200);
  } catch {
    return null;
  }
}

/** Rough traffic source classification from the referrer host. */
export function trafficSource(host: string | null): string {
  if (!host) return "direct";
  if (/(^|\.)google\./.test(host) || /bing\.com|duckduckgo|yahoo\.|yandex|ecosia|baidu/.test(host)) return "search";
  if (/facebook|instagram|twitter|x\.com|t\.co|linkedin|pinterest|reddit|youtube|whatsapp|telegram/.test(host)) return "social";
  return "referral";
}

export function isBot(ua: string | null) {
  return deviceTypeFromUA(ua) === "bot";
}

/** Maps a public path to a page type + slug for reporting. */
export function classifyPath(path: string): { pageType: string; slug: string | null } {
  const m = path.match(/^\/(product|category|guides|gifts|compare|blog)\/([^/?#]+)/);
  if (m) {
    const t = { product: "product", category: "category", guides: "guide", gifts: "gift", compare: "comparison", blog: "blog" }[m[1]]!;
    return { pageType: t, slug: decodeURIComponent(m[2]) };
  }
  if (path === "/") return { pageType: "home", slug: null };
  if (path.startsWith("/search")) return { pageType: "search", slug: null };
  return { pageType: "page", slug: null };
}
