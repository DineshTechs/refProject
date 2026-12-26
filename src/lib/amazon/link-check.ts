import "server-only";
import { db } from "@/lib/db";
import { isAmazonMarketplace } from "@/lib/affiliate/marketplace";
import { routedLinkStatus, storeUsesCuelinks } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { listAffiliateIds } from "@/lib/affiliate/registry";
import { inspectAffiliateUrl } from "@/lib/amazon/url";
import { inspectFlipkartUrl, isFlipkartLink } from "@/lib/flipkart/url";
import { inspectMyntraUrl, isMyntraLink } from "@/lib/myntra/url";

/** Saves one result. A price refresh or admin edit can write the same link at that moment (P2034): retry, then leave it for the next hourly check. */
async function saveCheck(id: string, status: "ACTIVE" | "MISSING_TAG" | "BROKEN", statusNote: string | null) {
  for (let i = 0; ; i++) {
    try {
      await db.affiliateLink.update({ where: { id }, data: { status, statusNote, lastCheckedAt: new Date() } });
      return;
    } catch (e) {
      if ((e as { code?: string }).code !== "P2034") throw e;
      if (i >= 4) return console.warn(`[link-check] ${id} is busy, left for the next check`);
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

/**
 * Affiliate link health check. Amazon pages are never fetched (no scraping);
 * a link is checked structurally:
 *  - URL must parse as a supported Amazon marketplace or short link,
 *  - its ASIN must match the product,
 *  - full URLs should carry one of your tracking tags (else MISSING_TAG).
 * Availability problems are detected by the Creators API refresh, which marks
 * links BROKEN when Amazon reports the item as not accessible.
 */
export async function checkAffiliateLinks(opts: { productId?: string; marketplaces?: string[]; limit?: number } = {}) {
  // Site and team members' IDs all count as your own (managed in Admin > Affiliate IDs).
  const [ids, routes] = await Promise.all([listAffiliateIds(), getLinkRoutes()]);
  const ownTags = new Set(ids.filter((e) => e.store === "AMAZON").map((e) => e.id.toLowerCase()));
  const ownFlipkart = new Set(ids.filter((e) => e.store === "FLIPKART").map((e) => e.id.toLowerCase()));
  const links = await db.affiliateLink.findMany({
    where: { ...(opts.productId ? { productId: opts.productId } : {}), ...(opts.marketplaces ? { marketplace: { in: opts.marketplaces } } : {}) },
    orderBy: { lastCheckedAt: "asc" }, // never-checked (null) links sort first on MongoDB
    take: opts.limit ?? 500,
    select: { id: true, url: true, asin: true, marketplace: true, trackingTag: true, externalId: true, status: true, statusNote: true, product: { select: { asin: true, marketplace: true } } },
  });
  const counts = { ACTIVE: 0, MISSING_TAG: 0, BROKEN: 0 };
  for (const l of links) {
    let status: "ACTIVE" | "MISSING_TAG" | "BROKEN" = "ACTIVE";
    let note: string | null = null;
    if (isMyntraLink(l)) {
      const m = inspectMyntraUrl(l.url);
      if (m.valid) ({ status, statusNote: note } = routedLinkStatus(l, routes));
      else {
        status = "BROKEN";
        note = m.error ?? "Invalid Myntra URL";
      }
      counts[status]++;
      await saveCheck(l.id, status, note);
      continue;
    }
    if (isFlipkartLink(l)) {
      const f = inspectFlipkartUrl(l.url);
      if (!f.valid) {
        status = "BROKEN";
        note = f.error ?? "Invalid Flipkart URL";
      } else if (l.status === "BROKEN" && l.statusNote && /no product/i.test(l.statusNote)) {
        // Keep "Flipkart has no product" until a successful price refresh.
        status = "BROKEN";
        note = l.statusNote;
      } else if (storeUsesCuelinks(l.marketplace, routes) || !f.affid) {
        ({ status, statusNote: note } = routedLinkStatus(l, routes));
      } else if (ownFlipkart.size && !ownFlipkart.has(f.affid.toLowerCase())) {
        status = "MISSING_TAG";
        note = `Flipkart affid "${f.affid}" is not one of your affiliate IDs.`;
      }
      counts[status]++;
      await saveCheck(l.id, status, note);
      continue;
    }
    const r = inspectAffiliateUrl(l.url);
    if (!r.valid) {
      status = "BROKEN";
      note = r.error ?? "Invalid Amazon URL";
    } else if (r.asin && r.asin !== (isAmazonMarketplace(l.product.marketplace) ? l.product.asin : l.asin)) {
      status = "BROKEN";
      note = `Link points to ASIN ${r.asin}, but the product is ${isAmazonMarketplace(l.product.marketplace) ? l.product.asin : l.asin}.`;
    } else if (!r.isShortLink && !r.tag) {
      status = "MISSING_TAG";
      note = "No tracking tag in the URL, so purchases may not be attributed to you.";
    } else if (r.tag && ownTags.size && !ownTags.has(r.tag.toLowerCase())) {
      status = "MISSING_TAG";
      note = `Tracking tag "${r.tag}" is not one of your configured tags.`;
    } else if (l.status === "BROKEN" && l.statusNote && /not accessible|ItemNotAccessible/i.test(l.statusNote)) {
      // Keep API-reported unavailability until the next successful API refresh clears it.
      status = "BROKEN";
      note = l.statusNote;
    }
    counts[status]++;
    await saveCheck(l.id, status, note);
  }
  return { checked: links.length, ...counts };
}
