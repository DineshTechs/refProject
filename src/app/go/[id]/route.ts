import { after, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requestInfo, deviceTypeFromUA } from "@/lib/request";
import { isBot, visitorHash } from "@/lib/analytics/track";
import { marketplaceForHost, SHORT_LINK_HOSTS } from "@/lib/amazon/marketplaces";
import { isFlipkartHost } from "@/lib/flipkart/url";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { idFromUrl, storeOfMarketplace } from "@/lib/affiliate/ids";

function isAmazonUrl(url: string) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return u.protocol === "https:" && (!!marketplaceForHost(host) || SHORT_LINK_HOSTS.includes(host));
  } catch {
    return false;
  }
}

/**
 * GET /go/:linkId — records an outbound affiliate click (Amazon or Flipkart), then redirects
 * (302) to the affiliate URL exactly as stored. The URL is never modified,
 * so the Associate tracking tag and Amazon attribution are preserved.
 * Only triggered by a visitor clicking a visible link; never automatic.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/go/[id]">) {
  const { id } = await ctx.params;
  const link = /^[a-z0-9]{10,40}$/i.test(id)
    ? await db.affiliateLink.findUnique({ where: { id }, select: { id: true, url: true, productId: true, marketplace: true, trackingTag: true, product: { select: { status: true } } } })
    : null;

  // Only redirect to Amazon or Flipkart URLs we stored ourselves (no open redirect).
  if (!link || !(isAmazonUrl(link.url) || isFlipkartHost(link.url))) {
    return new Response("Link not found", { status: 404, headers: { "x-robots-tag": "noindex, nofollow" } });
  }

  const info = await requestInfo();
  const placement = req.nextUrl.searchParams.get("pl")?.slice(0, 40) ?? null;
  const referrer = info.referer?.slice(0, 500) ?? null;
  let sourcePath: string | null = null;
  try {
    if (referrer && new URL(referrer).host === req.nextUrl.host) sourcePath = new URL(referrer).pathname.slice(0, 300);
  } catch {
    // ignore
  }

  // Save the affiliate ID the visitor is sent with, so reports stay right after an ID switch.
  const store = storeOfMarketplace(link.marketplace);
  const trackingTag = (idFromUrl(store, link.url) ?? link.trackingTag)?.slice(0, 64) ?? null;

  if (!isBot(info.userAgent) && !req.cookies.has(SESSION_COOKIE) && link.product.status === "PUBLISHED") {
    after(() =>
      db.affiliateClick
        .create({
          data: {
            productId: link.productId,
            linkId: link.id,
            placement,
            sourcePath,
            referrer: sourcePath ? null : referrer,
            deviceType: deviceTypeFromUA(info.userAgent),
            country: info.country,
            visitorHash: visitorHash(info),
            trackingTag,
            store,
          },
        })
        .catch((e) => console.error("click log failed", e)),
    );
  }

  return new Response(null, {
    status: 302,
    headers: {
      location: link.url,
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer-when-downgrade",
    },
  });
}
