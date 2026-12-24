import Link from "next/link";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { parseRange } from "@/lib/analytics/report";
import { requirePermissionPage } from "@/lib/auth/session";
import { affiliateIdDetail, affiliateIdReport } from "@/lib/affiliate/registry";
import { STORE_LABEL, STORES, type Store } from "@/lib/affiliate/ids";
import { PageHeader } from "@/components/admin/page-header";
import { BarChart } from "@/components/admin/bar-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";
import { AddIdForm, RowActions, SwitchLinksForm } from "./id-manager";

export const metadata = { title: "Affiliate IDs" };

const NONE = "__none__";
const KIND_LABEL = { default: "Default", site: "Site", member: "Team member", network: "Affiliate network" } as const;

export default async function AffiliateIdsPage({ searchParams }: PageProps<"/admin/affiliate-ids">) {
  const admin = await requirePermissionPage("affiliateIds");
  const sp = (await searchParams) as Record<string, string | undefined>;
  const range = parseRange(sp);
  const days = range.days ?? 30;
  const selStore: Store | null = STORES.find((s) => s === sp.store) ?? null;
  const selId = selStore && typeof sp.id === "string" ? (sp.id === NONE ? null : sp.id.slice(0, 64)) : undefined;

  const [report, members, detail] = await Promise.all([
    affiliateIdReport(range),
    db.admin.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    selStore && selId !== undefined ? affiliateIdDetail(selStore, selId, range) : null,
  ]);
  const isOwner = admin.role === "OWNER";
  const ownerOf = (r: (typeof report.rows)[number]) => (r.registered ? r.registered.owner : r.id ? "Not in your list" : "No ID");
  const unknown = report.rows.filter((r) => r.id && !r.registered && r.links > 0);
  const noId = report.rows.filter((r) => !r.id);
  const href = (extra: Record<string, string>) => `/admin/affiliate-ids?${new URLSearchParams({ days: String(days), ...extra })}`;

  return (
    <div>
      <PageHeader
        title="Affiliate IDs"
        description="Every Amazon tracking ID and Flipkart affiliate ID in one place, plus the links that go through Cuelinks: who owns it, how many links carry it, and how many clicks it got."
        actions={
          <>
            {[7, 30, 90, 365].map((d) => (
              <Button key={d} size="sm" variant={d === days ? "default" : "outline"} asChild>
                <Link href={`/admin/affiliate-ids?days=${d}${selStore ? `&store=${selStore}&id=${encodeURIComponent(selId ?? NONE)}` : ""}`}>{d === 365 ? "1 year" : `${d} days`}</Link>
              </Button>
            ))}
            <Button size="sm" variant="outline" asChild>
              <a href={`/api/admin/affiliate-ids/export?days=${days}`}>
                <Download /> CSV
              </a>
            </Button>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={`Clicks, last ${days} days`} value={formatNumber(report.totals.clicks)} />
        <Stat label="IDs in your list" value={formatNumber(report.rows.filter((r) => r.registered).length)} />
        <Stat label="Links with an ID not in your list" value={formatNumber(unknown.reduce((n, r) => n + r.links, 0))} warn={unknown.length > 0} />
        <Stat label="Links with no ID" value={formatNumber(noId.reduce((n, r) => n + r.links, 0))} warn={noId.some((r) => r.links > 0)} />
      </div>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">IDs and clicks</CardTitle>
          <CardDescription>
            Clicks are counted on your site when a visitor presses a store button, by the ID the visitor was sent with. Sales and earnings are only in your Amazon Associates, Flipkart Affiliate and Cuelinks dashboards. Cuelinks is set up in <Link className="underline" href="/admin/settings/cuelinks">Cuelinks &amp; Myntra</Link>.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Store</TableHead>
                <TableHead>ID</TableHead>
                <TableHead>Belongs to</TableHead>
                <TableHead className="text-right">Links</TableHead>
                <TableHead className="text-right">Products</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">Unique clickers</TableHead>
                <TableHead>Last click</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.rows.map((r) => {
                const selected = selStore === r.store && selId !== undefined && (selId ?? "").toLowerCase() === (r.id ?? "").toLowerCase();
                return (
                  <TableRow key={`${r.store}:${r.id ?? ""}`} className={selected ? "bg-muted/60" : undefined}>
                    <TableCell>{STORE_LABEL[r.store]}</TableCell>
                    <TableCell className="font-mono text-sm">
                      <Link className="underline-offset-2 hover:underline" href={href({ store: r.store, id: r.id ?? NONE })}>
                        {r.id ?? "(no ID)"}
                      </Link>
                      {r.registered?.kind === "default" ? <Badge className="ml-2">Default</Badge> : null}
                    </TableCell>
                    <TableCell>
                      {r.registered ? (
                        <span>
                          {ownerOf(r)} {r.registered.kind !== "default" ? <span className="text-xs text-muted-foreground">({KIND_LABEL[r.registered.kind]})</span> : null}
                        </span>
                      ) : (
                        <span className={r.id ? "text-amber-700" : "text-muted-foreground"}>{ownerOf(r)}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.store === "AMAZON" && r.links > 0 ? (
                        <Link className="underline-offset-2 hover:underline" href={`/admin/products?tag=${encodeURIComponent(r.id ?? "none")}`}>
                          {formatNumber(r.links)}
                        </Link>
                      ) : (
                        formatNumber(r.links)
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(r.products)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatNumber(r.clicks)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(r.uniqueClickers)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{r.lastClickAt ? formatDateTime(r.lastClickAt) : "—"}</TableCell>
                    <TableCell>
                      {r.registered && r.id && r.store !== "MYNTRA" && r.registered.kind !== "network" ? (
                        <RowActions store={r.store} id={r.id} kind={r.registered.kind} canEdit={r.registered.kind !== "member" || isOwner} />
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
              {report.rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                    No IDs yet. Add your Amazon tracking ID and Flipkart affiliate ID below.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {detail && selStore ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-base">
              {STORE_LABEL[selStore]} · <span className="font-mono">{selId ?? "(no ID)"}</span>
            </CardTitle>
            <CardDescription>
              {formatNumber(detail.links)} link(s) on {formatNumber(detail.products)} product(s). Clicks per day (IST), last {days} days.{" "}
              <Link className="underline" href={`/admin/affiliate-ids?days=${days}`}>
                Close
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <BarChart data={detail.series.map((d) => ({ x: d.day.slice(5), y: d.clicks, sub: d.day }))} label="Clicks per day" />
            <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
              <div>
                <h3 className="mb-2 text-sm font-medium">Top products</h3>
                {detail.topProducts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No clicks in this period.</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {detail.topProducts.map((p) => (
                      <li key={p.productId} className="flex justify-between gap-3">
                        <Link className="truncate underline-offset-2 hover:underline" href={`/admin/products/${p.productId}`}>
                          {p.title}
                        </Link>
                        <span className="tabular-nums text-muted-foreground">{formatNumber(p.clicks)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-medium">Where on the page</h3>
                {detail.placements.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No clicks in this period.</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {detail.placements.map((p) => (
                      <li key={p.key} className="flex justify-between gap-3">
                        <span className="truncate">{p.key}</span>
                        <span className="tabular-nums text-muted-foreground">{formatNumber(p.clicks)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add an ID</CardTitle>
            <CardDescription>
              The first site ID of a store becomes its default, used for new imports. {isOwner ? "You can also give an ID to a team member." : "Only the owner can give IDs to team members."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AddIdForm members={members} canAssign={isOwner} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Switch links to another ID</CardTitle>
            <CardDescription>Rewrites the ID in every matching link and keeps the rest of the link. Past clicks stay with the ID they were made on.</CardDescription>
          </CardHeader>
          <CardContent>
            <SwitchLinksForm options={report.rows.flatMap((r) => (r.store === "MYNTRA" || r.registered?.kind === "network" ? [] : { store: r.store, id: r.id, links: r.links, owner: ownerOf(r) }))} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className={`mt-1 text-2xl font-semibold tabular-nums ${warn ? "text-amber-700" : ""}`}>{value}</div>
      </CardContent>
    </Card>
  );
}
