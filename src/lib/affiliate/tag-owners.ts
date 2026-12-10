import "server-only";
import { db } from "@/lib/db";
import { AMAZON_LINKS, FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { getSettings } from "@/lib/settings";
import { buildAffiliateUrl, inspectAffiliateUrl, PARTNER_TAG_RE } from "@/lib/amazon/url";
import { getMarketplace, MARKETPLACES } from "@/lib/amazon/marketplaces";

/**
 * Who an affiliate tracking tag belongs to. Admin-only information: callers
 * must check the role before showing it.
 */
export type TagOwner = { tag: string; owner: string };

/** All known tags: team members' own tags, then the site tags from Amazon settings. */
export async function getTagOwners(): Promise<Map<string, TagOwner>> {
  const [amazon, members] = await Promise.all([
    getSettings("amazon"),
    db.admin.findMany({ where: { affiliateTags: { isEmpty: false } }, select: { name: true, affiliateTags: true } }),
  ]);
  const map = new Map<string, TagOwner>();
  for (const m of members) for (const t of m.affiliateTags) map.set(t.toLowerCase(), { tag: t, owner: m.name });
  for (const t of [amazon.partnerTag, ...amazon.additionalPartnerTags].filter(Boolean)) {
    if (!map.has(t.toLowerCase())) map.set(t.toLowerCase(), { tag: t, owner: "Site tag (Amazon settings)" });
  }
  return map;
}

export function describeTag(tag: string | null, owners: Map<string, TagOwner>): { tag: string | null; owner: string | null; state: "known" | "unknown" | "none" } {
  if (!tag) return { tag: null, owner: null, state: "none" };
  const o = owners.get(tag.toLowerCase());
  return o ? { tag, owner: o.owner, state: "known" } : { tag, owner: null, state: "unknown" };
}

export function normalizeTag(raw: string): string | null {
  const t = raw.trim();
  return PARTNER_TAG_RE.test(t) ? t : null;
}

/**
 * Puts `tag` on every affiliate link of the given products. Full links keep
 * their path and other parameters with only `tag` changed; short links
 * (amzn.to), whose tag cannot be edited, are replaced by the product link.
 * Returns the previous tags per product for the audit log.
 */
export async function replaceProductTags(productIds: string[], tag: string) {
  const links = await db.affiliateLink.findMany({
    where: { productId: { in: productIds }, ...AMAZON_LINKS },
    select: { id: true, productId: true, url: true, asin: true, marketplace: true, trackingTag: true },
  });
  const previous: Record<string, (string | null)[]> = {};
  for (const l of links) {
    (previous[l.productId] ??= []).push(l.trackingTag);
    const info = inspectAffiliateUrl(l.url);
    let url: string;
    if (info.valid && !info.isShortLink) {
      const u = new URL(l.url);
      u.searchParams.set("tag", tag);
      url = u.toString();
    } else {
      url = buildAffiliateUrl(getMarketplace(l.marketplace in MARKETPLACES ? l.marketplace : "IN"), l.asin, tag);
    }
    await db.affiliateLink.update({
      where: { id: l.id },
      data: { url, trackingTag: tag, status: "ACTIVE", statusNote: "Tracking tag set by an admin.", lastCheckedAt: new Date() },
    });
  }
  // Products without any link get one with the new tag.
  const withLinks = new Set(links.map((l) => l.productId));
  const missing = await db.product.findMany({ where: { id: { in: productIds.filter((id) => !withLinks.has(id)) }, marketplace: { not: FLIPKART_MARKETPLACE } }, select: { id: true, asin: true, marketplace: true } });
  for (const p of missing) {
    await db.affiliateLink.create({
      data: { productId: p.id, asin: p.asin, marketplace: p.marketplace, url: buildAffiliateUrl(getMarketplace(p.marketplace), p.asin, tag), trackingTag: tag, isPrimary: true, status: "ACTIVE", lastCheckedAt: new Date() },
    });
    previous[p.id] = [];
  }
  return { links: links.length + missing.length, previous };
}
