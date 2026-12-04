import "server-only";
import { headers } from "next/headers";
import { env } from "@/lib/env";

export type RequestInfo = {
  ip: string | null;
  userAgent: string | null;
  referer: string | null;
  country: string | null;
};

/**
 * Reads client information. Forwarded headers are only trusted when
 * TRUST_PROXY_HEADERS=true (i.e. the app runs behind a known reverse proxy).
 */
export async function requestInfo(): Promise<RequestInfo> {
  const h = await headers();
  const trust = env().TRUST_PROXY_HEADERS === "true";
  let ip: string | null = null;
  if (trust) {
    ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  }
  const country = trust
    ? h.get("cf-ipcountry") || h.get("x-vercel-ip-country") || h.get("x-country-code") || null
    : null;
  return {
    ip,
    userAgent: h.get("user-agent"),
    referer: h.get("referer"),
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
  };
}

export function deviceTypeFromUA(ua: string | null): "mobile" | "tablet" | "desktop" | "bot" | "unknown" {
  if (!ua) return "unknown";
  const s = ua.toLowerCase();
  if (/bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|headless/.test(s)) return "bot";
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/.test(s)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/.test(s)) return "mobile";
  return "desktop";
}
