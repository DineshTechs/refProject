import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/**
 * First-party analytics from AffiliateClick and PageView records. These are
 * outbound clicks and visits measured on this site only; sales and
 * commissions are not known here (they are reported in Associates Central).
 * Time buckets use India Standard Time.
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

export async function clickSeries(r: Range, g: Granularity) {
  const rows = await db.$queryRaw<{ bucket: string; clicks: bigint; uniques: bigint }[]>`
    SELECT to_char(date_trunc(${g}, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}), 'YYYY-MM-DD') AS bucket,
           count(*)::bigint AS clicks, count(DISTINCT "visitorHash")::bigint AS uniques
    FROM "AffiliateClick" WHERE "createdAt" BETWEEN ${r.from} AND ${r.to}
    GROUP BY 1 ORDER BY 1`;
  const views = await db.$queryRaw<{ bucket: string; views: bigint }[]>`
    SELECT to_char(date_trunc(${g}, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}), 'YYYY-MM-DD') AS bucket, count(*)::bigint AS views
    FROM "PageView" WHERE "createdAt" BETWEEN ${r.from} AND ${r.to}
    GROUP BY 1 ORDER BY 1`;
  const map = new Map<string, { bucket: string; clicks: number; uniques: number; views: number }>();
  const key = (d: string) => d;
  for (const v of views) map.set(key(v.bucket), { bucket: key(v.bucket), clicks: 0, uniques: 0, views: Number(v.views) });
  for (const c of rows) {
    const k = key(c.bucket);
    map.set(k, { bucket: k, views: map.get(k)?.views ?? 0, clicks: Number(c.clicks), uniques: Number(c.uniques) });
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
    db.$queryRaw<{ n: bigint }[]>`SELECT count(DISTINCT "visitorHash")::bigint AS n FROM "AffiliateClick" WHERE "createdAt" BETWEEN ${r.from} AND ${r.to}`,
    db.pageView.count({ where }),
    db.pageView.count({ where: { ...where, pageType: "product" } }),
  ]);
  return { clicks, uniqueClickers: Number(uniq[0]?.n ?? 0), views, productViews, ctr: productViews ? clicks / productViews : null };
}

export async function topProducts(r: Range, limit = 20) {
  const rows = await db.$queryRaw<{ productId: string; clicks: bigint; views: bigint }[]>`
    WITH c AS (SELECT "productId", count(*) AS clicks FROM "AffiliateClick" WHERE "createdAt" BETWEEN ${r.from} AND ${r.to} GROUP BY 1),
         v AS (SELECT "entityId" AS "productId", count(*) AS views FROM "PageView" WHERE "pageType" = 'product' AND "createdAt" BETWEEN ${r.from} AND ${r.to} AND "entityId" IS NOT NULL GROUP BY 1)
    SELECT coalesce(c."productId", v."productId") AS "productId", coalesce(c.clicks, 0)::bigint AS clicks, coalesce(v.views, 0)::bigint AS views
    FROM c FULL OUTER JOIN v ON c."productId" = v."productId"
    ORDER BY clicks DESC, views DESC LIMIT ${limit}`;
  const products = await db.product.findMany({
    where: { id: { in: rows.map((r) => r.productId) } },
    select: { id: true, title: true, asin: true, slug: true, primaryCategory: { select: { name: true } } },
  });
  return rows
    .map((row) => {
      const p = products.find((x) => x.id === row.productId);
      const clicks = Number(row.clicks);
      const views = Number(row.views);
      return p ? { ...p, clicks, views, ctr: views ? clicks / views : null } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
}

async function groupCount(table: "AffiliateClick" | "PageView", column: string, r: Range, limit = 10) {
  const col = Prisma.raw(`"${column.replace(/"/g, "")}"`);
  const tbl = Prisma.raw(`"${table}"`);
  const rows = await db.$queryRaw<{ k: string | null; n: bigint }[]>`
    SELECT ${col} AS k, count(*)::bigint AS n FROM ${tbl} WHERE "createdAt" BETWEEN ${r.from} AND ${r.to}
    GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`;
  return rows.map((x) => ({ key: x.k ?? "(none)", count: Number(x.n) }));
}

export async function breakdowns(r: Range) {
  const [placements, devices, sourcePages, trafficSources, referrers, categories] = await Promise.all([
    groupCount("AffiliateClick", "placement", r),
    groupCount("AffiliateClick", "deviceType", r),
    groupCount("AffiliateClick", "sourcePath", r),
    groupCount("PageView", "source", r),
    groupCount("PageView", "referrerHost", r),
    db.$queryRaw<{ name: string | null; n: bigint }[]>`
      SELECT cat."name" AS name, count(*)::bigint AS n FROM "AffiliateClick" c
      JOIN "Product" p ON p."id" = c."productId" LEFT JOIN "Category" cat ON cat."id" = p."primaryCategoryId"
      WHERE c."createdAt" BETWEEN ${r.from} AND ${r.to} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`.then((rows) =>
      rows.map((x) => ({ key: x.name ?? "(uncategorised)", count: Number(x.n) })),
    ),
  ]);
  return { placements, devices, sourcePages, trafficSources, referrers, categories };
}
