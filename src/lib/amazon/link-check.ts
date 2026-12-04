import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { inspectAffiliateUrl } from "@/lib/amazon/url";

/**
 * Affiliate link health check. Amazon pages are never fetched (no scraping);
 * a link is checked structurally:
 *  - URL must parse as a supported Amazon marketplace or short link,
 *  - its ASIN must match the product,
 *  - full URLs should carry one of your tracking tags (else MISSING_TAG).
 * Availability problems are detected by the Creators API refresh, which marks
 * links BROKEN when Amazon reports the item as not accessible.
 */
export async function checkAffiliateLinks(opts: { productId?: string; limit?: number } = {}) {
  const amazon = await getSettings("amazon");
  const ownTags = new Set([amazon.partnerTag, ...amazon.additionalPartnerTags].filter(Boolean).map((t) => t.toLowerCase()));
  const links = await db.affiliateLink.findMany({
    where: opts.productId ? { productId: opts.productId } : {},
    orderBy: { lastCheckedAt: "asc" }, // never-checked (null) links sort first on MongoDB
    take: opts.limit ?? 500,
    select: { id: true, url: true, asin: true, status: true, statusNote: true, product: { select: { asin: true } } },
  });
  const counts = { ACTIVE: 0, MISSING_TAG: 0, BROKEN: 0 };
  for (const l of links) {
    const r = inspectAffiliateUrl(l.url);
    let status: "ACTIVE" | "MISSING_TAG" | "BROKEN" = "ACTIVE";
    let note: string | null = null;
    if (!r.valid) {
      status = "BROKEN";
      note = r.error ?? "Invalid Amazon URL";
    } else if (r.asin && r.asin !== l.product.asin) {
      status = "BROKEN";
      note = `Link points to ASIN ${r.asin}, but the product is ${l.product.asin}.`;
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
    await db.affiliateLink.update({ where: { id: l.id }, data: { status, statusNote: note, lastCheckedAt: new Date() } });
  }
  return { checked: links.length, ...counts };
}
