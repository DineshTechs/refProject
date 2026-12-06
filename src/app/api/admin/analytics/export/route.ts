import { adminRoute } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clickSeries, parseRange, topProducts, type Granularity } from "@/lib/analytics/report";

const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Prevent spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

/**
 * GET /api/admin/analytics/export?type=clicks|products|series&days=30 (or from/to)
 * CSV export of first-party analytics. Admin session required (GET has no side effects).
 */
export const GET = adminRoute(async (req, _ctx, admin) => {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const range = parseRange(sp);
  const type = ["clicks", "products", "series"].includes(sp.type) ? sp.type : "clicks";
  let csv: string;
  if (type === "products") {
    const rows = await topProducts(range, 1000);
    csv = toCsv([["product_id", "asin", "title", "category", "page_views", "outbound_clicks", "click_through_rate"], ...rows.map((r) => [r.id, r.asin, r.title, r.primaryCategory?.name ?? "", r.views, r.clicks, r.ctr === null ? "" : r.ctr.toFixed(4)])]);
  } else if (type === "series") {
    const g = (["day", "week", "month"].includes(sp.g) ? sp.g : "day") as Granularity;
    const rows = await clickSeries(range, g);
    csv = toCsv([[`${g}_start_ist`, "page_views", "outbound_clicks", "unique_clickers"], ...rows.map((r) => [r.bucket, r.views, r.clicks, r.uniques])]);
  } else {
    const rows = await db.affiliateClick.findMany({
      where: { createdAt: { gte: range.from, lte: range.to } },
      orderBy: { createdAt: "asc" },
      take: 100_000,
      select: { createdAt: true, placement: true, sourcePath: true, deviceType: true, country: true, product: { select: { asin: true, title: true } } },
    });
    csv = toCsv([["time_utc", "asin", "product", "placement", "source_page", "device", "country"], ...rows.map((r) => [r.createdAt, r.product.asin, r.product.title, r.placement, r.sourcePath, r.deviceType, r.country])]);
  }
  await audit({ adminId: admin.id, action: "analytics.export", details: { type } });
  const name = `${type}-${range.from.toISOString().slice(0, 10)}-to-${range.to.toISOString().slice(0, 10)}.csv`;
  return new Response("﻿" + csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}, ["OWNER", "ADMIN"]);
