import "server-only";
import { db } from "@/lib/db";
import { getSettings, saveSettings } from "@/lib/settings";
import { asDocs, mDate, rawDate, rawNum } from "@/lib/mongo";
import type { Range } from "@/lib/analytics/report";
import { buildAffiliateUrl } from "@/lib/amazon/url";
import { getMarketplace, MARKETPLACES } from "@/lib/amazon/marketplaces";
import { cuelinksTag, routedId, storeUsesCuelinks } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { idFromUrl, idKey, retagUrl, storeOfMarketplace, type Store } from "@/lib/affiliate/ids";

/**
 * Where an affiliate ID is kept:
 *  - "default": the store's main site ID (Amazon settings partner tag, Flipkart settings affid),
 *  - "site":    other site IDs (Amazon additional tags, Flipkart additional IDs),
 *  - "member":  a team member's own IDs (Admin.affiliateTags / Admin.flipkartIds),
 *  - "network": Cuelinks, for the stores set to go through it (Cuelinks settings). Only in reports.
 */
export type IdKind = "default" | "site" | "member" | "network";

export type AffiliateId = {
  store: Store;
  id: string;
  kind: IdKind;
  owner: string;
  ownerId: string | null;
};

/** Every affiliate ID the site knows about, defaults first. */
export async function listAffiliateIds(): Promise<AffiliateId[]> {
  const [amazon, flipkart, members] = await Promise.all([
    getSettings("amazon"),
    getSettings("flipkart"),
    db.admin.findMany({
      where: { OR: [{ affiliateTags: { isEmpty: false } }, { flipkartIds: { isEmpty: false } }] },
      select: { id: true, name: true, affiliateTags: true, flipkartIds: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const out: AffiliateId[] = [];
  const seen = new Set<string>();
  const add = (e: AffiliateId) => {
    const k = idKey(e.store, e.id);
    if (!e.id || seen.has(k)) return;
    seen.add(k);
    out.push(e);
  };
  if (amazon.partnerTag) add({ store: "AMAZON", id: amazon.partnerTag, kind: "default", owner: "Site", ownerId: null });
  if (flipkart.affiliateId) add({ store: "FLIPKART", id: flipkart.affiliateId, kind: "default", owner: "Site", ownerId: null });
  for (const m of members) {
    for (const t of m.affiliateTags) add({ store: "AMAZON", id: t, kind: "member", owner: m.name, ownerId: m.id });
    for (const t of m.flipkartIds) add({ store: "FLIPKART", id: t, kind: "member", owner: m.name, ownerId: m.id });
  }
  for (const t of amazon.additionalPartnerTags) add({ store: "AMAZON", id: t, kind: "site", owner: "Site", ownerId: null });
  for (const t of flipkart.additionalAffiliateIds) add({ store: "FLIPKART", id: t, kind: "site", owner: "Site", ownerId: null });
  return out;
}

/** True when `id` is already registered for `store` anywhere. */
export async function findAffiliateId(store: Store, id: string) {
  const all = await listAffiliateIds();
  return all.find((e) => idKey(e.store, e.id) === idKey(store, id)) ?? null;
}

/** Adds a site ID or a team member's ID. */
export async function addAffiliateId(store: Store, id: string, ownerId: string | null) {
  if (ownerId) {
    const field = store === "AMAZON" ? "affiliateTags" : "flipkartIds";
    const m = await db.admin.findUnique({ where: { id: ownerId }, select: { affiliateTags: true, flipkartIds: true } });
    if (!m) throw new Error("Team member not found.");
    if (m[field].length >= 10) throw new Error("At most 10 IDs per person for each store.");
    await db.admin.update({ where: { id: ownerId }, data: { [field]: [...m[field], id] } });
    return;
  }
  if (store === "AMAZON") {
    const s = await getSettings("amazon");
    if (!s.partnerTag) await saveSettings("amazon", { ...s, partnerTag: id });
    else await saveSettings("amazon", { ...s, additionalPartnerTags: [...s.additionalPartnerTags, id] });
  } else {
    const s = await getSettings("flipkart");
    if (!s.affiliateId) await saveSettings("flipkart", { ...s, affiliateId: id });
    else await saveSettings("flipkart", { ...s, additionalAffiliateIds: [...s.additionalAffiliateIds, id] });
  }
}

const without = (list: string[], id: string) => list.filter((t) => t.toLowerCase() !== id.toLowerCase());

/** Removes an ID from wherever it is kept. The default ID can't be removed while others exist; switch the default first. */
export async function removeAffiliateId(e: AffiliateId) {
  if (e.kind === "member" && e.ownerId) {
    const field = e.store === "AMAZON" ? "affiliateTags" : "flipkartIds";
    const m = await db.admin.findUnique({ where: { id: e.ownerId }, select: { affiliateTags: true, flipkartIds: true } });
    if (m) await db.admin.update({ where: { id: e.ownerId }, data: { [field]: without(m[field], e.id) } });
    return;
  }
  if (e.store === "AMAZON") {
    const s = await getSettings("amazon");
    await saveSettings("amazon", { ...s, partnerTag: e.kind === "default" ? "" : s.partnerTag, additionalPartnerTags: without(s.additionalPartnerTags, e.id) });
  } else {
    const s = await getSettings("flipkart");
    await saveSettings("flipkart", { ...s, affiliateId: e.kind === "default" ? "" : s.affiliateId, additionalAffiliateIds: without(s.additionalAffiliateIds, e.id) });
  }
}

/**
 * Makes a site ID the store's default (used for new imports and links without an ID).
 * The old default stays as an additional site ID.
 */
export async function makeDefaultId(e: AffiliateId) {
  if (e.store === "AMAZON") {
    const s = await getSettings("amazon");
    const rest = without(s.additionalPartnerTags, e.id);
    await saveSettings("amazon", { ...s, partnerTag: e.id, additionalPartnerTags: s.partnerTag && s.partnerTag.toLowerCase() !== e.id.toLowerCase() ? [s.partnerTag, ...rest] : rest });
  } else {
    const s = await getSettings("flipkart");
    const rest = without(s.additionalAffiliateIds, e.id);
    await saveSettings("flipkart", { ...s, affiliateId: e.id, additionalAffiliateIds: s.affiliateId && s.affiliateId.toLowerCase() !== e.id.toLowerCase() ? [s.affiliateId, ...rest] : rest });
  }
}

// ---------------------------------------------------------------------------
// Tracking report
// ---------------------------------------------------------------------------

export type IdStats = {
  store: Store;
  /** null = links or clicks without any affiliate ID. */
  id: string | null;
  links: number;
  products: number;
  clicks: number;
  uniqueClickers: number;
  lastClickAt: Date | null;
};

/** Registered IDs plus Cuelinks for the stores that go through it now. */
async function reportIds(): Promise<AffiliateId[]> {
  const [ids, routes] = await Promise.all([listAffiliateIds(), getLinkRoutes()]);
  // These two stores' names are also their marketplaces.
  const network = (["FLIPKART", "MYNTRA"] as const)
    .filter((store) => storeUsesCuelinks(store, routes))
    .map((store) => ({ store, id: cuelinksTag(routes.cuelinksId), kind: "network" as const, owner: "Cuelinks", ownerId: null }));
  return [...ids, ...network];
}

/** The affiliate ID a click on each link is made with today, which for Flipkart and Myntra can be Cuelinks. */
async function clickIds() {
  const [links, routes] = await Promise.all([linkIds(), getLinkRoutes()]);
  return links.map((l) => ({ ...l, tag: l.store === "AMAZON" ? l.tag : routedId({ marketplace: l.marketplace, url: l.url, trackingTag: l.trackingTag }, routes) }));
}

/** The affiliate ID of each stored link, by store (link.trackingTag, else read from the URL). */
async function linkIds() {
  const links = await db.affiliateLink.findMany({ select: { id: true, productId: true, asin: true, marketplace: true, trackingTag: true, url: true } });
  return links.map((l) => {
    const store = storeOfMarketplace(l.marketplace);
    return { ...l, store, tag: l.trackingTag || idFromUrl(store, l.url) };
  });
}

/**
 * Clicks per affiliate ID in the range. Each click carries the ID it was sent
 * with (saved since this feature); older clicks fall back to their link's current ID.
 */
async function clickStats(r: Range, match: Record<string, unknown> = {}) {
  const rows = await db.affiliateClick.aggregateRaw({
    pipeline: [
      { $match: { createdAt: { $gte: mDate(r.from), $lte: mDate(r.to) }, ...match } },
      { $lookup: { from: "AffiliateLink", localField: "linkId", foreignField: "_id", as: "l" } },
      {
        $project: {
          createdAt: 1,
          visitorHash: 1,
          productId: 1,
          tag: { $ifNull: ["$trackingTag", { $first: "$l.trackingTag" }] },
          store: {
            $ifNull: ["$store", { $cond: [{ $in: [{ $first: "$l.marketplace" }, ["FLIPKART", "MYNTRA"]] }, { $first: "$l.marketplace" }, "AMAZON"] }],
          },
        },
      },
      {
        $group: {
          _id: { s: "$store", t: { $toLower: { $ifNull: ["$tag", ""] } } },
          tag: { $first: "$tag" },
          clicks: { $sum: 1 },
          visitors: { $addToSet: "$visitorHash" },
          last: { $max: "$createdAt" },
        },
      },
      { $project: { tag: 1, clicks: 1, last: 1, uniques: { $size: { $filter: { input: "$visitors", cond: { $ne: ["$$this", null] } } } } } },
    ],
  });
  return asDocs(rows).map((d) => {
    const k = d._id as { s: string; t: string };
    return {
      store: storeOfMarketplace(k.s),
      id: d.tag ? String(d.tag) : null,
      clicks: rawNum(d.clicks),
      uniques: rawNum(d.uniques),
      last: d.last ? rawDate(d.last) : null,
    };
  });
}

/**
 * One row per affiliate ID: registered IDs (even with no links or clicks yet),
 * plus any unregistered ID found on links or clicks, plus "no ID" per store.
 */
export async function affiliateIdReport(r: Range) {
  const [registry, links, clicks] = await Promise.all([reportIds(), clickIds(), clickStats(r)]);
  const rows = new Map<string, IdStats & { products_: Set<string> }>();
  const row = (store: Store, id: string | null) => {
    const k = idKey(store, id);
    let x = rows.get(k);
    if (!x) {
      x = { store, id, links: 0, products: 0, clicks: 0, uniqueClickers: 0, lastClickAt: null, products_: new Set() };
      rows.set(k, x);
    }
    return x;
  };
  for (const e of registry) row(e.store, e.id);
  for (const l of links) {
    const x = row(l.store, l.tag);
    x.links++;
    x.products_.add(l.productId);
  }
  for (const c of clicks) {
    const x = row(c.store, c.id);
    x.clicks += c.clicks;
    x.uniqueClickers += c.uniques;
    if (c.last && (!x.lastClickAt || c.last > x.lastClickAt)) x.lastClickAt = c.last;
  }
  const byKey = new Map(registry.map((e) => [idKey(e.store, e.id), e]));
  const out = [...rows.values()]
    .filter((x) => x.id !== null || x.links > 0 || x.clicks > 0)
    .map(({ products_, ...x }) => ({ ...x, products: products_.size, registered: x.id ? (byKey.get(idKey(x.store, x.id)) ?? null) : null }));
  const order = (x: (typeof out)[number]) => (x.registered ? ["default", "network", "member", "site"].indexOf(x.registered.kind) : x.id ? 4 : 5);
  out.sort((a, b) => a.store.localeCompare(b.store) || order(a) - order(b) || b.clicks - a.clicks);
  const totals = { clicks: clicks.reduce((n, c) => n + c.clicks, 0), links: links.length };
  return { rows: out, totals };
}

/** Clicks for one ID: per IST day, and its top products and placements. */
export async function affiliateIdDetail(store: Store, id: string | null, r: Range) {
  const links = (await clickIds()).filter((l) => idKey(l.store, l.tag) === idKey(store, id));
  const linkIdList = links.map((l) => l.id);
  const tagMatch = id
    ? { $regex: `^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" }
    : null;
  // Clicks sent with this ID, or older clicks (no saved ID) on links that carry it now.
  const where = {
    createdAt: { $gte: mDate(r.from), $lte: mDate(r.to) },
    $or: [
      { trackingTag: tagMatch, store: store === "AMAZON" ? { $nin: ["FLIPKART", "MYNTRA"] } : store },
      { trackingTag: null, linkId: { $in: linkIdList } },
    ],
  };
  const TZ = "Asia/Kolkata";
  const [daily, top, placements] = await Promise.all([
    db.affiliateClick.aggregateRaw({
      pipeline: [{ $match: where }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", timezone: TZ, date: "$createdAt" } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }],
    }),
    db.affiliateClick.aggregateRaw({
      pipeline: [{ $match: where }, { $group: { _id: "$productId", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 15 }],
    }),
    db.affiliateClick.aggregateRaw({
      pipeline: [{ $match: where }, { $group: { _id: { $ifNull: ["$placement", "unknown"] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 10 }],
    }),
  ]);
  const topRows = asDocs(top).map((d) => ({ productId: String(d._id), clicks: rawNum(d.n) }));
  const products = await db.product.findMany({ where: { id: { in: topRows.map((t) => t.productId) } }, select: { id: true, title: true, slug: true } });
  const pmap = new Map(products.map((p) => [p.id, p]));
  // Continuous IST days for the chart.
  const counts = new Map(asDocs(daily).map((d) => [String(d._id), rawNum(d.n)]));
  const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const series: { day: string; clicks: number }[] = [];
  for (let t = r.from.getTime(); t <= r.to.getTime() + 86400_000 && series.length < 400; t += 86400_000) {
    const k = ist(new Date(Math.min(t, r.to.getTime())));
    if (!series.length || series[series.length - 1].day !== k) series.push({ day: k, clicks: counts.get(k) ?? 0 });
  }
  return {
    links: links.length,
    products: new Set(links.map((l) => l.productId)).size,
    series,
    topProducts: topRows.map((t) => ({ ...t, title: pmap.get(t.productId)?.title ?? "(deleted product)", slug: pmap.get(t.productId)?.slug ?? null })),
    placements: asDocs(placements).map((d) => ({ key: String(d._id), clicks: rawNum(d.n) })),
  };
}

// ---------------------------------------------------------------------------
// Switching links to another ID
// ---------------------------------------------------------------------------

/**
 * Moves every link of `store` that carries `from` (null = links with no ID) to `to`.
 * Amazon short links become the product link with the new tag. Flipkart short
 * links can't be edited and are left as they are; they are counted in `skipped`.
 */
export async function moveLinks(store: Store, from: string | null, to: string) {
  const links = (await linkIds()).filter((l) => idKey(l.store, l.tag) === idKey(store, from));
  let moved = 0;
  const skipped: string[] = [];
  for (const l of links) {
    let r = retagUrl(store, l.url, to);
    // An Amazon short link (amzn.to) is replaced by the product link with the new tag, as on the products page.
    if (!r.ok && r.reason === "short-link" && store === "AMAZON" && l.asin) {
      r = { ok: true, url: buildAffiliateUrl(getMarketplace(l.marketplace in MARKETPLACES ? l.marketplace : "IN"), l.asin, to) };
    }
    if (!r.ok) {
      skipped.push(l.productId);
      continue;
    }
    await db.affiliateLink.update({
      where: { id: l.id },
      data: { url: r.url, trackingTag: to, status: "ACTIVE", statusNote: `Affiliate ID switched to ${to} by an admin.`, lastCheckedAt: new Date() },
    });
    moved++;
  }
  return { matched: links.length, moved, skipped: skipped.length };
}
