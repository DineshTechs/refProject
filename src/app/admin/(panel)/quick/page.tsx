import { PageHeader } from "@/components/admin/page-header";
import { totals } from "@/lib/analytics/report";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermissionPage } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { daysAgo } from "@/lib/format";
import { QuickControls } from "./quick-controls";

export const metadata = { title: "Quick Controls" };

/** The everyday controls on one phone-sized page. Home screen of the Telegram mini app. */
export default async function QuickPage() {
  const admin = await requirePermissionPage("products");
  const draft = { status: { in: ["DRAFT" as const, "REVIEW" as const] } };
  const [live, drafts, clicks, recent] = await Promise.all([
    db.product.count({ where: { status: "PUBLISHED" } }),
    db.product.count({ where: draft }),
    hasPermission(admin, "analytics") ? totals({ from: daysAgo(7), to: new Date() }).then((t) => t.clicks) : null,
    db.product.findMany({
      where: draft,
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, title: true, seoScore: true, images: { where: { isPrimary: true }, take: 1, select: { url: true } } },
    }),
  ]);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Quick Controls" />
      <QuickControls
        stats={[
          { label: "Live", value: live, href: "/admin/products?status=PUBLISHED" },
          { label: "Drafts", value: drafts, href: "/admin/products?status=DRAFT" },
          ...(clicks == null ? [] : [{ label: "Clicks, 7 days", value: clicks, href: "/admin/analytics" }]),
        ]}
        drafts={recent.map((p) => ({ id: p.id, title: p.title, seoScore: p.seoScore, image: p.images[0]?.url ?? null }))}
        canFixAll={hasPermission(admin, "seo")}
        access={{ role: admin.role, permissions: admin.permissions }}
      />
    </div>
  );
}
