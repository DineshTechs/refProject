import { adminRoute } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { siteUrl } from "@/lib/env";

/** GET /api/admin/subscribers/export — CSV of active newsletter subscribers with unsubscribe links. */
export const GET = adminRoute(async (_req, _ctx, admin) => {
  const rows = await db.newsletterSubscriber.findMany({ where: { status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
  const base = siteUrl().replace(/\/$/, "");
  // Quote fields and neutralise spreadsheet formulas (an email local part may start with = + - @).
  const esc = (v: string) => {
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = ["email,consent_at_utc,unsubscribe_url", ...rows.map((r) => [esc(r.email), r.consentAt.toISOString(), `${base}/unsubscribe/${r.unsubscribeToken}`].join(","))].join("\n");
  await audit({ adminId: admin.id, action: "subscribers.export", details: { count: rows.length } });
  return new Response("﻿" + csv + "\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="subscribers.csv"', "cache-control": "no-store" },
  });
}, ["OWNER", "ADMIN"]);
