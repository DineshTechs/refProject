import { after, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requestInfo, deviceTypeFromUA } from "@/lib/request";
import { isBot, visitorHash } from "@/lib/analytics/track";
import { marketplaceForHost, SHORT_LINK_HOSTS } from "@/lib/amazon/marketplaces";
import { isFlipkartHost } from "@/lib/flipkart/url";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { idFromUrl, storeOfMarketplace } from "@/lib/affiliate/ids";
import { outboundUrl, routedId, subIdOf, type LinkRoutes } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { isMyntraHost } from "@/lib/myntra/url";

function isAmazonUrl(url: string) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return u.protocol === "https:" && (!!marketplaceForHost(host) || SHORT_LINK_HOSTS.includes(host));
  } catch {
    return false;
  }
}

/** The stored link, or null unless it points at Amazon, Flipkart or Myntra (no open redirect). */
async function findLink(id: string) {
  const link = /^[a-z0-9]{10,40}$/i.test(id)
    ? await db.affiliateLink.findUnique({ where: { id }, select: { id: true, url: true, productId: true, marketplace: true, trackingTag: true, product: { select: { status: true, slug: true } } } })
    : null;
  return link && (isAmazonUrl(link.url) || isFlipkartHost(link.url) || isMyntraHost(link.url)) ? link : null;
}

function notFound() {
  return new Response("Link not found", { status: 404, headers: { "x-robots-tag": "noindex, nofollow" } });
}

/** Saves the click after the response is sent; skips bots, the site's own team and unpublished products. */
async function recordClick(req: NextRequest, link: NonNullable<Awaited<ReturnType<typeof findLink>>>, routes: LinkRoutes) {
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
  const id = store === "AMAZON" ? (idFromUrl(store, link.url) ?? link.trackingTag) : routedId(link, routes);
  const trackingTag = id?.slice(0, 64) ?? null;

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
}

/**
 * GET /go/:linkId — records an outbound affiliate click (Amazon, Flipkart or Myntra), then
 * redirects (302). An Amazon URL is never modified, so the Associate tracking tag and Amazon
 * attribution are preserved. Flipkart and Myntra links can go through Cuelinks (see outboundUrl).
 * Only triggered by a visitor clicking a visible link; never automatic.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/go/[id]">) {
  const link = await findLink((await ctx.params).id);
  if (!link) return notFound();
  const routes = await getLinkRoutes();
  await recordClick(req, link, routes);

  return new Response(null, {
    status: 302,
    headers: {
      location: outboundUrl(link, routes, subIdOf(routes.subId, link.product.slug, req.nextUrl.searchParams.get("pl"))),
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer-when-downgrade",
    },
  });
}

/**
 * POST /go/:linkId — records the click only. Sent by store buttons on phones, which
 * link straight to the store so its app can open (see StoreLink).
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/go/[id]">) {
  const link = await findLink((await ctx.params).id);
  if (!link) return notFound();
  await recordClick(req, link, await getLinkRoutes());
  return new Response(null, { status: 204 });
}
