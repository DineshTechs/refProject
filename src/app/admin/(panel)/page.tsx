import Link from "next/link";
import { ArrowRight, CircleCheck, DownloadCloud } from "lucide-react";
import { db } from "@/lib/db";
import { PageHeader, EmptyState } from "@/components/admin/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatNumber, relativeTime } from "@/lib/format";
import { requireAdmin } from "@/lib/auth/session";
import { canOpenPath } from "@/lib/auth/permissions";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const metadata = { title: "Dashboard" };

async function getStats() {
  const since7 = new Date(Date.now() - 7 * 86400_000);
  const since30 = new Date(Date.now() - 30 * 86400_000);
  const [
    total,
    published,
    drafts,
    importFailures,
    categories,
    guides,
    clicksAll,
    clicks30,
    topProducts,
    recentActivity,
    seoBuckets,
    incomplete,
    unread,
  ] = await Promise.all([
    db.product.count(),
    db.product.count({ where: { status: "PUBLISHED" } }),
    db.product.count({ where: { status: { in: ["DRAFT", "REVIEW"] } } }),
    db.importJob.count({ where: { status: "FAILED", createdAt: { gte: since7 } } }),
    db.category.count(),
    db.buyingGuide.count(),
    db.affiliateClick.count(),
    db.affiliateClick.count({ where: { createdAt: { gte: since30 } } }),
    db.affiliateClick.groupBy({
      by: ["productId"],
      where: { createdAt: { gte: since30 } },
      _count: { _all: true },
      orderBy: { _count: { productId: "desc" } },
      take: 5,
    }),
    db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { admin: { select: { name: true } } } }),
    Promise.all([
      db.product.count({ where: { seoScore: null } }),
      db.product.count({ where: { seoScore: { gte: 80 } } }),
      db.product.count({ where: { seoScore: { gte: 50, lt: 80 } } }),
      db.product.count({ where: { seoScore: { lt: 50 } } }),
    ]).then(([unscored, good, fair, poor]) => [
      { bucket: "unscored", count: unscored },
      { bucket: "good", count: good },
      { bucket: "fair", count: fair },
      { bucket: "poor", count: poor },
    ]),
    db.product.count({ where: { completeness: { not: "COMPLETE" } } }),
    db.contactMessage.count({ where: { isRead: false } }),
  ]);
  const topIds = topProducts.map((t) => t.productId);
  const topNames = await db.product.findMany({ where: { id: { in: topIds } }, select: { id: true, title: true } });
  return {
    total,
    published,
    drafts,
    importFailures,
    categories,
    guides,
    clicksAll,
    clicks30,
    incomplete,
    unread,
    top: topProducts.map((t) => ({
      id: t.productId,
      title: topNames.find((n) => n.id === t.productId)?.title ?? "Deleted product",
      clicks: t._count._all,
    })),
    recentActivity,
    seo: Object.fromEntries(seoBuckets.map((b) => [b.bucket, Number(b.count)])) as Record<string, number>,
  };
}

function Stat({ label, value, href, hint }: { label: string; value: number; href?: string; hint?: string }) {
  const body = (
    <Card className="h-full transition-colors hover:border-primary/40">
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{formatNumber(value)}</CardTitle>
      </CardHeader>
      {hint ? <CardContent className="text-xs text-muted-foreground">{hint}</CardContent> : null}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default async function DashboardPage({ searchParams }: PageProps<"/admin">) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const s = await getStats();
  // Each part of the dashboard shows only when its section is open to this account.
  const can = (href: string) => canOpenPath(admin, href);
  const fullAccess = admin.role === "OWNER" || admin.role === "ADMIN";
  const stats = [
    { label: "Total products", value: s.total, href: "/admin/products", hint: `In ${formatNumber(s.categories)} categories` },
    { label: "Published products", value: s.published, href: "/admin/products?status=PUBLISHED", hint: "Live on the site" },
    { label: "Buying guides", value: s.guides, href: "/admin/guides", hint: "Including gift pages" },
    { label: "Affiliate clicks (30 days)", value: s.clicks30, href: "/admin/analytics", hint: `${formatNumber(s.clicksAll)} all time. Clicks, not purchases` },
  ].filter((st) => can(st.href));
  const todo = [
    { label: "Unread messages", value: s.unread, href: "/admin/pages/inbox", action: "Open inbox" },
    { label: "Drafts waiting for review", value: s.drafts, href: "/admin/products?status=DRAFT", action: "Review" },
    { label: "Products with missing details", value: s.incomplete, href: "/admin/products?completeness=PARTIAL", action: "Complete" },
    { label: "Imports failed in the last 7 days", value: s.importFailures, href: "/admin/import-history?status=FAILED", action: "See why" },
  ].filter((t) => can(t.href));
  const open = todo.filter((t) => t.value > 0);
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Overview of your catalogue, content and affiliate clicks."
        actions={
          can("/admin/import") ? (
            <Button asChild>
              <Link href="/admin/import">
                <DownloadCloud /> Import product
              </Link>
            </Button>
          ) : null
        }
      />

      {sp.denied ? (
        <Alert className="mb-4">
          <AlertDescription>Your account does not have access to that section. Ask the site owner if you need it.</AlertDescription>
        </Alert>
      ) : null}

      {stats.length ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {stats.map((st) => (
            <Stat key={st.label} {...st} />
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Welcome, {admin.name}. Use the menu to open the sections you have access to.
          </CardContent>
        </Card>
      )}

      {todo.length ? (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-base">Needs your attention</CardTitle>
          </CardHeader>
          <CardContent>
            {open.length ? (
              <ul className="divide-y text-sm">
                {open.map((t) => (
                  <li key={t.label} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-10 text-lg font-semibold tabular-nums">{formatNumber(t.value)}</span>
                    <span className="flex-1">{t.label}</span>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={t.href}>{t.action}</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <CircleCheck className="size-4 text-emerald-600" /> All caught up.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {can("/admin/analytics") ? (
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">Top products (30 days)</CardTitle>
            <CardDescription>By outbound affiliate clicks</CardDescription>
          </CardHeader>
          <CardContent>
            {s.top.length === 0 ? (
              <p className="text-sm text-muted-foreground">No affiliate clicks recorded yet.</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {s.top.map((t, i) => (
                  <li key={t.id} className="flex items-center gap-2">
                    <span className="w-4 text-muted-foreground">{i + 1}.</span>
                    <Link href={`/admin/products/${t.id}`} className="flex-1 truncate hover:underline">
                      {t.title}
                    </Link>
                    <Badge variant="secondary">{t.clicks}</Badge>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
        ) : null}

        {can("/admin/seo") ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">SEO health</CardTitle>
            <CardDescription>Product SEO scores</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {[
              ["good", "Good (80–100)", "bg-emerald-500"],
              ["fair", "Fair (50–79)", "bg-amber-500"],
              ["poor", "Needs work (<50)", "bg-red-500"],
              ["unscored", "Not scored yet", "bg-muted-foreground"],
            ].map(([k, label, color]) => (
              <div key={k} className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${color}`} />
                <span className="flex-1">{label}</span>
                <span className="tabular-nums">{s.seo[k] ?? 0}</span>
              </div>
            ))}
            <Button variant="link" className="px-0" asChild>
              <Link href="/admin/seo">
                Open SEO Manager <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
        ) : null}

        {fullAccess ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent activity</CardTitle>
          </CardHeader>
          <CardContent>
            {s.recentActivity.length === 0 ? (
              <EmptyState title="No activity yet" />
            ) : (
              <ul className="space-y-2 text-sm">
                {s.recentActivity.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      <span className="font-medium">{a.admin?.name ?? "System"}</span>{" "}
                      <span className="text-muted-foreground">{a.action.replace(/[._]/g, " ")}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        ) : null}
      </div>
    </>
  );
}
