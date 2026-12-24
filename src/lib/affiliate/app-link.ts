import { marketplaceForHost, MARKETPLACES, SHORT_LINK_HOSTS, type MarketplaceCode } from "@/lib/amazon/marketplaces";
import { buildAffiliateUrl } from "@/lib/amazon/url";
import { inspectFlipkartUrl, isFlipkartLink } from "@/lib/flipkart/url";

export type AppLinkSource = { marketplace: string; url: string; asin?: string | null; trackingTag?: string | null };

/**
 * The store URL a phone should be given directly, so the store's app can open.
 * iPhones only hand a link to an app when the tapped link itself is the store's
 * URL; a redirect (our /go link, or a short link such as amzn.to) stays in the browser.
 *
 * - Amazon: the stored URL. A short link becomes the product link when its tag is known.
 * - Flipkart: the dl.flipkart.com/dl/ form, the one Flipkart tracks in its app
 *   (https://affiliate.flipkart.com/tools/mobile-tracking-info).
 *
 * The affiliate ID is always kept. Returns null when no such URL is known; the
 * button then keeps using /go.
 */
export function appLinkUrl(link: AppLinkSource): string | null {
  let u: URL;
  try {
    u = new URL(link.url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;

  if (isFlipkartLink(link)) {
    const f = inspectFlipkartUrl(link.url);
    // Without an affid in the URL, or with a short link, there is nothing safe to rewrite.
    if (!f.valid || f.isShortLink || !f.affid) return null;
    u.hostname = "dl.flipkart.com";
    if (!u.pathname.startsWith("/dl/")) u.pathname = `/dl${u.pathname}`;
    return u.toString();
  }

  const host = u.hostname.toLowerCase();
  if (SHORT_LINK_HOSTS.includes(host)) {
    const marketplace = MARKETPLACES[link.marketplace as MarketplaceCode];
    return marketplace && link.asin && link.trackingTag ? buildAffiliateUrl(marketplace, link.asin, link.trackingTag) : null;
  }
  return marketplaceForHost(host) ? link.url : null;
}
