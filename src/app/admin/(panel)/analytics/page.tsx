import Link from "next/link";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { breakdowns, clickSeries, parseRange, topProducts, totals, type Granularity } from "@/lib/analytics/report";
import { checkAffiliateLinks } from "@/lib/amazon/link-check";
import { requirePermission, requirePermissionPage } from "@/lib/auth/session";
import { PageHeader } from "@/components/admin/page-header";
import { BarChart } from "@/components/admin/bar-chart";
import { TestButton } from "@/components/admin/test-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber, formatPercent } from "@/lib/format";

export const metadata = { title: "Affiliate Analytics" };

async function runLinkCheck() {
  "use server";
  await requirePermission("analytics");
  const r = await checkAffiliateLinks({ limit: 2000 });
  return { ok: r.BROKEN === 0, message: `Checked ${r.checked} link(s): ${r.ACTIVE} OK, ${r.MISSING_TAG} missing/unknown tag, ${r.BROKEN} broken.` };
}

function Breakdown({ title, rows, total, note }: { title: string; rows: { key: string; count: number }[]; total: number; note?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {note ? <CardDescription>{note}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No data yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {rows.map((r) => (
              <li key={r.key}>
                <div className="flex justify-between gap-3">
                  <span className="truncate">{r.key}</span>
                  <span className="text-muted-foreground tabular-nums">{formatNumber(r.count)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-muted">
                  <div className="h-1.5 rounded-full bg-primary/70" style={{ width: `${total ? Math.max(2, (r.count / total) * 100) : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  await requirePermissionPage("analytics");
  const sp = await searchParams;
  const range = parseRange(sp as Record<string, string>);
  const g = (["day", "week", "month"].includes(sp.g as string) ? sp.g : "day") as Granularity;
  const [t, series, top, b, linkHealth] = await Promise.all([
    totals(range),
    clickSeries(range, g),
    topProducts(range, 20),
    breakdowns(range),
    db.affiliateLink.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(range.days ? { days: String(range.days) } : { from: sp.from as string, to: sp.to as string }), g, ...extra });
    return p.toString();
  };
  const links = Object.fromEntries(linkHealth.map((l) => [l.status, l._count._all])) as Record<string, number>;

  return (
    <>
      <PageHeader
        title="Affiliate Analytics"
        description="Outbound clicks and page views measured on this site (cookieless; bots and signed-in team members excluded). Times in IST."
        actions={
          <>
            <Button asChild variant="outline">
              <a href={`/api/admin/analytics/export?${qs({ type: "clicks" })}`}>
                <Download /> Clicks CSV
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`/api/admin/analytics/export?${qs({ type: "products" })}`}>
                <Download /> Products CSV
              </a>
            </Button>
          </>
        }
      />
      <Alert className="mb-4">
        <AlertDescription>
          Sales and commissions are not shown here: Amazon reports them in Associates Central. Clicks are visits to Amazon from this site, not purchases.
        </AlertDescription>
      </Alert>

      <form className="mb-4 flex flex-wrap items-end gap-3 text-sm" action="/admin/analytics">
        <div className="flex gap-1">
          {[7, 30, 90, 365].map((d) => (
            <Link key={d} href={`/admin/analytics?days=${d}&g=${g}`} className={`rounded-md border px-3 py-1.5 ${range.days === d ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted"}`}>
              {d === 365 ? "1 year" : `${d} days`}
            </Link>
          ))}
        </div>
        <label className="flex flex-col gap-1">
          From
          <input type="date" name="from" defaultValue={typeof sp.from === "string" ? sp.from : ""} className="h-9 rounded-md border px-2" />
        </label>
        <label className="flex flex-col gap-1">
          To
          <input type="date" name="to" defaultValue={typeof sp.to === "string" ? sp.to : ""} className="h-9 rounded-md border px-2" />
        </label>
        <label className="flex flex-col gap-1">
          Group by
          <select name="g" defaultValue={g} className="h-9 rounded-md border bg-background px-2">
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
          </select>
        </label>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Outbound clicks", formatNumber(t.clicks)],
          ["Unique clickers (daily)", formatNumber(t.uniqueClickers)],
          ["Page views", formatNumber(t.views)],
          ["Product page click-through", t.ctr === null ? "—" : formatPercent(t.ctr)],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardHeader>
              <CardDescription>{label}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card className="mb-4">
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Outbound clicks per {g}</CardTitle>
            <CardDescription>Hover a bar for details. Full numbers in the table below or the CSV.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <a href={`/api/admin/analytics/export?${qs({ type: "series" })}`}>
              <Download /> CSV
            </a>
          </Button>
        </CardHeader>
        <CardContent>
          <BarChart label="Clicks" data={series.map((s) => ({ x: s.bucket, y: s.clicks, sub: `${s.views} page views · ${s.uniques} unique clickers` }))} />
          {series.length ? (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
              <Table className="mt-2">
                <TableHeader>
                  <TableRow>
                    <TableHead>{g === "day" ? "Date" : `${g} starting`}</TableHead>
                    <TableHead className="text-right">Page views</TableHead>
                    <TableHead className="text-right">Clicks</TableHead>
                    <TableHead className="text-right">Unique clickers</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {series.map((s) => (
                    <TableRow key={s.bucket}>
                      <TableCell>{s.bucket}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.views}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.clicks}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.uniques}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Products</CardTitle>
          <CardDescription>Ranked by outbound clicks.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {top.length === 0 ? (
            <p className="text-sm text-muted-foreground">No product views or clicks in this period.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Views</TableHead>
                  <TableHead className="text-right">Clicks</TableHead>
                  <TableHead className="text-right">Click-through</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {top.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="max-w-sm truncate">
                      <Link href={`/admin/products/${p.id}`} className="hover:underline">
                        {p.title}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs">{p.primaryCategory?.name ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(p.views)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(p.clicks)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.ctr === null ? "—" : formatPercent(p.ctr)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="mb-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Breakdown title="Clicks by placement" rows={b.placements} total={t.clicks} />
        <Breakdown title="Clicks by category" rows={b.categories} total={t.clicks} />
        <Breakdown title="Clicks by device" rows={b.devices} total={t.clicks} />
        <Breakdown title="Pages sending clicks" rows={b.sourcePages} total={t.clicks} />
        <Breakdown title="Traffic sources (page views)" rows={b.trafficSources} total={t.views} />
        <Breakdown title="Referring sites" rows={b.referrers.filter((r) => r.key !== "(none)")} total={t.views} />
        <Breakdown
          title="Countries (page views)"
          rows={b.countries}
          total={t.views}
          note="From your CDN's country header (Cloudflare, Vercel). Needs TRUST_PROXY_HEADERS=true; otherwise shows (none)."
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Affiliate link health</CardTitle>
          <CardDescription>Checked hourly without visiting Amazon pages: URL format, ASIN match and tracking tag. Amazon API refreshes flag unavailable items.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-4">
            <span>OK: {links.ACTIVE ?? 0}</span>
            <span>Missing or unknown tag: {links.MISSING_TAG ?? 0}</span>
            <span>Broken: {links.BROKEN ?? 0}</span>
            <span>Not checked yet: {links.UNCHECKED ?? 0}</span>
          </div>
          <TestButton label="Check all links now" run={runLinkCheck} />
          {(links.BROKEN ?? 0) + (links.MISSING_TAG ?? 0) > 0 ? (
            <Link href="/admin/products?link=problem" className="text-primary underline">
              View products with link problems
            </Link>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}
