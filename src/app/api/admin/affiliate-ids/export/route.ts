import { adminRoute } from "@/lib/api";
import { audit } from "@/lib/audit";
import { parseRange } from "@/lib/analytics/report";
import { affiliateIdReport } from "@/lib/affiliate/registry";
import { STORE_LABEL } from "@/lib/affiliate/ids";

const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Prevent spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** GET /api/admin/affiliate-ids/export?days=30 (or from/to): one CSV row per affiliate ID. */
export const GET = adminRoute(async (req, _ctx, admin) => {
  const range = parseRange(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await affiliateIdReport(range);
  const lines = [
    ["store", "affiliate_id", "belongs_to", "kind", "links", "products", "clicks", "unique_clickers", "last_click_utc"],
    ...rows.map((r) => [STORE_LABEL[r.store], r.id ?? "(no ID)", r.registered?.owner ?? (r.id ? "Not in your list" : ""), r.registered?.kind ?? "", r.links, r.products, r.clicks, r.uniqueClickers, r.lastClickAt]),
  ];
  await audit({ adminId: admin.id, action: "affiliateId.export" });
  const name = `affiliate-ids-${range.from.toISOString().slice(0, 10)}-to-${range.to.toISOString().slice(0, 10)}.csv`;
  return new Response("\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\n") + "\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}, ["OWNER", "ADMIN"]);
