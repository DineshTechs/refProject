import Link from "next/link";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/env";
import { PageHeader } from "@/components/admin/page-header";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/format";
import { recalculateSeoScores } from "./actions";
import { RedirectForm, RedirectRowActions } from "./redirect-tools";

export const metadata = { title: "SEO Manager" };

const TABS = [
  ["overview", "Overview"],
  ["redirects", "Redirects"],
  ["searches", "Site search"],
  ["google", "Search Console"],
] as const;

type Issue = { severity: string; code: string; message: string };
/** Products store the full report ({ score, issues }); guides store the issue array. */
function issuesOf(v: unknown): Issue[] {
  if (Array.isArray(v)) return v as Issue[];
  const i = (v as { issues?: unknown } | null)?.issues;
  return Array.isArray(i) ? (i as Issue[]) : [];
}

export default async function SeoPage({ searchParams }: PageProps<"/admin/seo">) {
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "overview";
  return (
    <>
      <PageHeader
        title="SEO Manager"
        description="Scores and checks are guidance for page quality. They do not guarantee indexing or rankings."
        actions={<TestButton label="Recalculate scores" run={recalculateSeoScores} />}
      />
      <nav className="mb-4 flex gap-1 border-b text-sm">
        {TABS.map(([k, label]) => (
          <Link key={k} href={`/admin/seo?tab=${k}`} className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {label}
          </Link>
        ))}
      </nav>
      {tab === "overview" ? <Overview /> : null}
      {tab === "redirects" ? <Redirects /> : null}
      {tab === "searches" ? <Searches /> : null}
      {tab === "google" ? <Google /> : null}
    </>
  );
}

async function Overview() {
  const [products, missingMeta, guides, noindexCount] = await Promise.all([
    db.product.findMany({
      where: { status: { in: ["PUBLISHED", "DRAFT"] } },
      orderBy: [{ seoScore: { sort: "asc", nulls: "first" } }],
      take: 50,
      select: { id: true, title: true, status: true, seoScore: true, seoIssues: true },
    }),
    db.product.count({ where: { status: "PUBLISHED", OR: [{ seo: null }, { seo: { metaDescription: null } }] } }),
    db.buyingGuide.findMany({ orderBy: [{ seoScore: { sort: "asc", nulls: "first" } }], take: 20, select: { id: true, title: true, status: true, seoScore: true } }),
    db.sEOMetadata.count({ where: { noindex: true } }),
  ]);
  const scored = products.filter((p) => p.seoScore !== null);
  const avg = scored.length ? Math.round(scored.reduce((a, p) => a + (p.seoScore ?? 0), 0) / scored.length) : null;
  const issueCounts = new Map<string, { message: string; n: number }>();
  for (const p of products) {
    for (const i of issuesOf(p.seoIssues)) {
      const cur = issueCounts.get(i.code);
      issueCounts.set(i.code, { message: i.message.replace(/\(\d+ words\)/, "").trim(), n: (cur?.n ?? 0) + 1 });
    }
  }
  const topIssues = [...issueCounts.values()].sort((a, b) => b.n - a.n).slice(0, 8);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Average product score (lowest 50)</CardDescription>
            <CardTitle className="text-2xl">{avg ?? "—"}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Published products without a meta description</CardDescription>
            <CardTitle className="text-2xl">{missingMeta}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Pages set to noindex</CardDescription>
            <CardTitle className="text-2xl">{noindexCount}</CardTitle>
          </CardHeader>
        </Card>
      </div>
      {topIssues.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Most common issues</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {topIssues.map((i) => (
                <li key={i.message} className="flex justify-between gap-4">
                  <span>{i.message}</span>
                  <span className="text-muted-foreground tabular-nums">{i.n}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Products needing attention</CardTitle>
          <CardDescription>Lowest scores first.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {products.length === 0 ? (
            <p className="text-sm text-muted-foreground">No products yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Top issue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="max-w-sm truncate">
                      <Link href={`/admin/products/${p.id}?tab=seo`} className="hover:underline">
                        {p.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge value={p.status} />
                    </TableCell>
                    <TableCell>
                      <ScoreBadge score={p.seoScore} />
                    </TableCell>
                    <TableCell className="max-w-sm truncate text-xs text-muted-foreground">{(issuesOf(p.seoIssues))[0]?.message ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {guides.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Buying guides</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {guides.map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-4">
                <Link href={`/admin/guides/${g.id}`} className="truncate hover:underline">
                  {g.title}
                </Link>
                <ScoreBadge score={g.seoScore} />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

async function Redirects() {
  const rows = await db.redirect.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Redirects</CardTitle>
        <CardDescription>Slug changes create permanent redirects automatically. Permanent redirects are served as HTTP 308, which search engines treat like 301. Redirects apply when no live page exists at the old path.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <RedirectForm />
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Hits</TableHead>
                <TableHead>Note</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    No redirects yet.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((r) => (
                  <TableRow key={r.id} className={r.isActive ? "" : "opacity-50"}>
                    <TableCell className="max-w-xs truncate font-mono text-xs">{r.fromPath}</TableCell>
                    <TableCell className="max-w-xs truncate font-mono text-xs">{r.toPath}</TableCell>
                    <TableCell>{r.statusCode === 302 || r.statusCode === 307 ? "Temporary" : "Permanent"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(r.hits)}</TableCell>
                    <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{r.note}</TableCell>
                    <TableCell>
                      <RedirectRowActions id={r.id} isActive={r.isActive} />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

async function Searches() {
  const since = new Date(Date.now() - 30 * 86400_000);
  const [top, zero] = await Promise.all([
    db.searchQuery.groupBy({ by: ["query"], where: { createdAt: { gte: since } }, _count: { _all: true }, orderBy: { _count: { query: "desc" } }, take: 30 }),
    db.searchQuery.groupBy({
      by: ["query"],
      where: { createdAt: { gte: since }, resultCount: 0 },
      _count: { _all: true },
      orderBy: { _count: { query: "desc" } },
      take: 30,
    }),
  ]);
  const list = (rows: typeof top, empty: string) =>
    rows.length ? (
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.query} className="flex justify-between gap-4">
            <span className="truncate">{r.query}</span>
            <span className="text-muted-foreground tabular-nums">{r._count._all}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-sm text-muted-foreground">{empty}</p>
    );
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Top searches (30 days)</CardTitle>
          <CardDescription>What visitors search for on this site.</CardDescription>
        </CardHeader>
        <CardContent>{list(top, "No searches yet.")}</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Searches with no results</CardTitle>
          <CardDescription>Ideas for products or guides to add.</CardDescription>
        </CardHeader>
        <CardContent>{list(zero, "None in the last 30 days.")}</CardContent>
      </Card>
    </div>
  );
}

async function Google() {
  const [site, google, lastProduct] = await Promise.all([
    getSettings("site"),
    getSettings("google"),
    db.product.findFirst({ where: { status: "PUBLISHED" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
  ]);
  const base = (site.url || siteUrl()).replace(/\/$/, "");
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Google Search Console</CardTitle>
          <CardDescription>Verification and property are set in Website Settings → Integrations.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div>Verification tag: {site.gscVerification ? "set (added to the home page)" : "not set"}</div>
          <div>Property: {google.searchConsoleProperty || "not set"}</div>
          <div>
            Sitemap to submit once:{" "}
            <a className="font-mono text-primary underline" href={`${base}/sitemap.xml`} target="_blank" rel="noreferrer">
              {base}/sitemap.xml
            </a>
          </div>
          <div>Last product update: {formatDateTime(lastProduct?.updatedAt)}</div>
          <p className="pt-2 text-muted-foreground">
            Submit the sitemap once in Search Console; Google re-reads it on its own schedule. This site does not use the Indexing API or resubmit URLs
            automatically, because Google only supports that API for job postings and livestream pages.
          </p>
          <a className="inline-block pt-1 text-primary underline" href="https://search.google.com/search-console" target="_blank" rel="noreferrer">
            Open Search Console
          </a>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Technical SEO in place</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5 text-sm text-muted-foreground">
          <p>• Server-rendered pages with canonical URLs, Open Graph and Twitter cards.</p>
          <p>• Sitemap index split by type; noindex pages are excluded.</p>
          <p>• robots.txt blocks admin, APIs, outbound /go/ links and internal search.</p>
          <p>• JSON-LD: Product (offer only with a fresh price), BreadcrumbList, Organization, WebSite search, Article, ItemList, FAQPage when 2+ FAQs are visible.</p>
          <p>• Automatic 301 redirects when slugs change; crawlable numbered pagination.</p>
        </CardContent>
      </Card>
    </div>
  );
}
