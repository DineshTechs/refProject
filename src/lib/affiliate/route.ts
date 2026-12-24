/**
 * Where a store button sends the visitor. Flipkart and Myntra links are stored
 * as the store's own product page; how they earn is decided when a visitor
 * clicks: through Cuelinks, or directly with the site's own affiliate ID.
 * Turning Cuelinks off for a store therefore switches all its links at once.
 * Pure helpers, no database access, so they can be unit tested.
 */
import { flipkartPageUrl, inspectFlipkartUrl, isFlipkartLink, withAffid } from "@/lib/flipkart/url";
import { inspectMyntraUrl, isMyntraLink, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";

const CUELINKS_HOSTS = ["linksredirect.com", "www.linksredirect.com"];
const CID_RE = /^\d{1,12}$/;
const PUB_ID_RE = /^\d{1,12}CL\d{1,12}$/i;

export type LinkRoutes = {
  /** Cuelinks channel ID (cid) or publisher ID (123CL456); "" when not set up or switched off. */
  cuelinksId: string;
  /** Send this store's links through Cuelinks. */
  flipkart: boolean;
  myntra: boolean;
  /** The site's own Flipkart affid, for direct links that carry none. */
  flipkartId: string;
  /** Parameters added to direct Myntra links, e.g. "aff_id=me". */
  myntraParams: string;
  /** What Cuelinks is told about a click (see subIdOf). */
  subId: "product" | "button" | "none";
  myntraButtons: "always" | "earning" | "never";
};

/** The Cuelinks ID in what an admin pasted: the ID itself, or any link made with Cuelinks' link tool. */
export function parseCuelinksId(raw: string): string | null {
  const v = raw.trim();
  if (CID_RE.test(v)) return v;
  if (PUB_ID_RE.test(v)) return v.toUpperCase();
  try {
    const u = new URL(v);
    if (!CUELINKS_HOSTS.includes(u.hostname.toLowerCase())) return null;
    const id = u.searchParams.get("cid") ?? u.searchParams.get("pub_id") ?? "";
    return CID_RE.test(id) ? id : PUB_ID_RE.test(id) ? id.toUpperCase() : null;
  } catch {
    return null;
  }
}

/** A Cuelinks link to `target`. `subid` shows up next to each sale in Cuelinks' transaction report. */
export function cuelinksUrl(id: string, target: string, subid?: string | null): string {
  const u = new URL("https://linksredirect.com/");
  if (PUB_ID_RE.test(id)) u.searchParams.set("pub_id", id);
  else u.searchParams.set("cid", id);
  u.searchParams.set("source", "linkkit");
  if (subid) u.searchParams.set("subid", subid.slice(0, 60));
  u.searchParams.set("url", target);
  return u.toString();
}

/** The sub ID of a click: the product's page name, also with the button that was pressed, or nothing. */
export function subIdOf(mode: LinkRoutes["subId"], slug: string, placement: string | null): string | null {
  if (mode === "none") return null;
  // Cuelinks links carry up to 60 characters, and the button must not be cut off.
  return mode === "button" && placement ? `${slug.slice(0, 59 - Math.min(placement.length, 25))}_${placement.slice(0, 25)}` : slug;
}

type RoutedLink = { marketplace: string; url: string; trackingTag?: string | null };

/** True when this store's links go through Cuelinks. */
export function storeUsesCuelinks(marketplace: string, r: LinkRoutes): boolean {
  if (!r.cuelinksId) return false;
  return isFlipkartLink({ marketplace }) ? r.flipkart : isMyntraLink({ marketplace }) ? r.myntra : false;
}

/** True when clicks on Myntra links can earn. */
export const myntraEarns = (r: LinkRoutes) => storeUsesCuelinks(MYNTRA_MARKETPLACE, r) || !!r.myntraParams;

/** Whether visitors see Myntra buttons. */
export const showsMyntra = (r: LinkRoutes) => r.myntraButtons === "always" || (r.myntraButtons === "earning" && myntraEarns(r));

/** The plain product page to hand to Cuelinks, or null when the link has to go out directly. */
function cuelinksTarget(link: RoutedLink, r: LinkRoutes): string | null {
  if (!storeUsesCuelinks(link.marketplace, r)) return null;
  // Another program's ID must not travel along. A short link hides its product page, so it can't be cleaned.
  return isFlipkartLink(link) ? flipkartPageUrl(link.url) : inspectMyntraUrl(link.url).page;
}

/** The affiliate ID a click on this link is made with, as shown on the Affiliate IDs page. */
export function routedId(link: RoutedLink, r: LinkRoutes): string | null {
  if (cuelinksTarget(link, r)) return cuelinksTag(r.cuelinksId);
  if (isFlipkartLink(link)) {
    const f = inspectFlipkartUrl(link.url);
    return f.affid || link.trackingTag || (f.isShortLink ? null : r.flipkartId) || null;
  }
  return link.trackingTag || null;
}

export const cuelinksTag = (id: string) => `cuelinks-${id}`;

/** The URL a visitor is sent to. Amazon links are always used exactly as stored. */
export function outboundUrl(link: RoutedLink, r: LinkRoutes, subid?: string | null): string {
  const target = cuelinksTarget(link, r);
  if (target) return cuelinksUrl(r.cuelinksId, target, subid);
  if (isFlipkartLink(link)) return inspectFlipkartUrl(link.url).isShortLink ? link.url : withAffid(link.url, r.flipkartId);
  if (isMyntraLink(link) && r.myntraParams) {
    const u = new URL(link.url);
    for (const [k, v] of new URLSearchParams(r.myntraParams)) u.searchParams.set(k, v);
    return u.toString();
  }
  return link.url;
}

/** Whether clicks on a stored Flipkart or Myntra link can earn, for the link's status in the admin. */
export function routedLinkStatus(link: RoutedLink, r: LinkRoutes): { status: "ACTIVE" | "MISSING_TAG"; statusNote: string | null } {
  if (cuelinksTarget(link, r)) return { status: "ACTIVE", statusNote: "Goes through Cuelinks." };
  if (isMyntraLink(link)) {
    return r.myntraParams
      ? { status: "ACTIVE", statusNote: null }
      : { status: "MISSING_TAG", statusNote: "Myntra links earn nothing yet. Add your Cuelinks ID in Cuelinks Settings." };
  }
  if (inspectFlipkartUrl(link.url).isShortLink) {
    return {
      status: "ACTIVE",
      statusNote: storeUsesCuelinks(link.marketplace, r) ? "Short links can't go through Cuelinks. Paste the full Flipkart product link to use it." : null,
    };
  }
  return routedId(link, r)
    ? { status: "ACTIVE", statusNote: null }
    : { status: "MISSING_TAG", statusNote: "No affid in the link. Add your Flipkart affiliate ID in Flipkart Settings, or a Cuelinks ID." };
}
