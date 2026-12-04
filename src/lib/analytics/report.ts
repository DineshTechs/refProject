import "server-only";
import { db } from "@/lib/db";
import { asDocs, mDate, rawNum } from "@/lib/mongo";

/**
 * First-party analytics from AffiliateClick and PageView records. These are
 * outbound clicks and visits measured on this site only; sales and
 * commissions are not known here (they are reported in Associates Central).
 * Time buckets use India Standard Time. Aggregations run in MongoDB.
 */

export type Granularity = "day" | "week" | "month";
export type Range = { from: Date; to: Date };

export function parseRange(sp: { from?: string | string[]; to?: string | string[]; days?: string | string[] }): Range & { days: number | null } {
  const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const f = iso(sp.from);
  const t = iso(sp.to);
  if (f && t && f <= t) {
    // Interpret dates as IST calendar days.
    return { from: new Date(`${f}T00:00:00+05:30`), to: new Date(`${t}T23:59:59.999+05:30`), days: null };
  }
  const days = [7, 30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const to = new Date();
  return { from: new Date(to.getTime() - days * 86400_000), to, days };
}

const TZ = "Asia/Kolkata";
const inRange = (r: Range) => ({ createdAt: { $gte: mDate(r.from), $lte: mDate(r.to) } });

/** IST calendar bucket (YYYY-MM-DD of the day, ISO week start Monday, or month start). */
const bucketExpr = (g: Granularity) => ({
  $dateToString: {
    format: "%Y-%m-%d",
    timezone: TZ,
    date: { $dateTrunc: { date: "$createdAt", unit: g, timezone: TZ, ...(g === "week" ? { startOfWeek: "monday" } : {}) } },
  },
});

export async function clickSeries(r: Range, g: Granularity) {
  const [clickRows, viewRows] = await Promise.all([
    db.affiliateClick.aggregateRaw({
      pipeline: [
        { $match: inRange(r) },
        { $group: { _id: bucketExpr(g), clicks: { $sum: 1 }, visitors: { $addToSet: "$visitorHash" } } },
        { $project: { clicks: 1, uniques: { $size: { $filter: { input: "$visitors", cond: { $ne: ["$$this", null] } } } } } },
      ],
    }),
    db.pageView.aggregateRaw({
      pipeline: [{ $match: inRange(r) }, { $group: { _id: bucketExpr(g), views: { $sum: 1 } } }],
    }),
  ]);
  const map = new Map<string, { bucket: string; clicks: number; uniques: number; views: number }>();
  for (const v of asDocs(viewRows)) {
    const k = String(v._id);
    map.set(k, { bucket: k, clicks: 0, uniques: 0, views: rawNum(v.views) });
  }
  for (const c of asDocs(clickRows)) {
    const k = String(c._id);
    map.set(k, { bucket: k, views: map.get(k)?.views ?? 0, clicks: rawNum(c.clicks), uniques: rawNum(c.uniques) });
  }
  if (g === "day" && r.to.getTime() - r.from.getTime() <= 366 * 86400_000) {
    // Fill days without activity so the time axis is continuous (IST calendar days).
    const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    for (let t = r.from.getTime(); t <= r.to.getTime(); t += 86400_000) {
      const k = ist(new Date(t));
      if (!map.has(k)) map.set(k, { bucket: k, clicks: 0, uniques: 0, views: 0 });
    }
  }
  return [...map.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));
}

export async function totals(r: Range) {
  const where = { createdAt: { gte: r.from, lte: r.to } };
  const [clicks, uniq, views, productViews] = await Promise.all([
    db.affiliateClick.count({ where }),
    db.affiliateClick.aggregateRaw({
      pipeline: [
        { $match: { ...inRange(r), visitorHash: { $ne: null } } },
        { $group: { _id: "$visitorHash" } },
        { $count: "n" },
      ],
    }),
    db.pageView.count({ where }),
    db.pageView.count({ where: { ...where, pageType: "product" } }),
  ]);
  const uniqueClickers = rawNum(asDocs(uniq)[0]?.n ?? 0);
  return { clicks, uniqueClickers, views, productViews, ctr: productViews ? clicks / productViews : null };
}

export async function topProducts(r: Range, limit = 20) {
  const where = { createdAt: { gte: r.from, lte: r.to } };
  const [clickGroups, viewGroups] = await Promise.all([
    db.affiliateClick.groupBy({ by: ["productId"], where, _count: { _all: true } }),
    db.pageView.groupBy({ by: ["entityId"], where: { ...where, pageType: "product", entityId: { not: null } }, _count: { _all: true } }),
  ]);
  const stats = new Map<string, { clicks: number; views: number }>();
  for (const c of clickGroups) stats.set(c.productId, { clicks: c._count._all, views: 0 });
  for (const v of viewGroups) {
    if (!v.entityId) continue;
    const s = stats.get(v.entityId) ?? { clicks: 0, views: 0 };
    s.views = v._count._all;
    stats.set(v.entityId, s);
  }
  const ranked = [...stats.entries()].sort((a, b) => b[1].clicks - a[1].clicks || b[1].views - a[1].views);
  const products = await db.product.findMany({
    where: { id: { in: ranked.slice(0, limit * 2).map(([id]) => id) } },
    select: { id: true, title: true, asin: true, slug: true, primaryCategory: { select: { name: true } } },
  });
  return ranked
    .map(([id, s]) => {
      const p = products.find((x) => x.id === id);
      return p ? { ...p, clicks: s.clicks, views: s.views, ctr: s.views ? s.clicks / s.views : null } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, limit);
}

type Groupable = {
  AffiliateClick: "placement" | "deviceType" | "sourcePath" | "country";
  PageView: "source" | "referrerHost" | "deviceType" | "country";
};

async function groupCount<T extends keyof Groupable>(table: T, column: Groupable[T], r: Range, limit = 10) {
  const pipeline = [
    { $match: inRange(r) },
    { $group: { _id: `$${column}`, n: { $sum: 1 } } },
    { $sort: { n: -1 } },
    { $limit: limit },
  ];
  const rows = table === "AffiliateClick" ? await db.affiliateClick.aggregateRaw({ pipeline }) : await db.pageView.aggregateRaw({ pipeline });
  return asDocs(rows).map((x) => ({ key: x._id == null || x._id === "" ? "(none)" : String(x._id), count: rawNum(x.n) }));
}

async function clicksByCategory(r: Range, limit = 10) {
  const groups = await db.affiliateClick.groupBy({ by: ["productId"], where: { createdAt: { gte: r.from, lte: r.to } }, _count: { _all: true } });
  if (!groups.length) return [];
  const products = await db.product.findMany({
    where: { id: { in: groups.map((g) => g.productId) } },
    select: { id: true, primaryCategory: { select: { name: true } } },
  });
  const byCat = new Map<string, number>();
  for (const g of groups) {
    const name = products.find((p) => p.id === g.productId)?.primaryCategory?.name ?? "(uncategorised)";
    byCat.set(name, (byCat.get(name) ?? 0) + g._count._all);
  }
  return [...byCat.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export async function breakdowns(r: Range) {
  const [placements, devices, sourcePages, trafficSources, referrers, categories, countries] = await Promise.all([
    groupCount("AffiliateClick", "placement", r),
    groupCount("AffiliateClick", "deviceType", r),
    groupCount("AffiliateClick", "sourcePath", r),
    groupCount("PageView", "source", r),
    groupCount("PageView", "referrerHost", r),
    clicksByCategory(r),
    groupCount("PageView", "country", r),
  ]);
  return { placements, devices, sourcePages, trafficSources, referrers, categories, countries };
}
