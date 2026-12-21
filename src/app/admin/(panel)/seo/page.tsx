import Link from "next/link";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/env";
import { PageHeader } from "@/components/admin/page-header";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { TestButton } from "@/components/admin/test-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { daysAgo, formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { searchConsoleConfigured, searchConsoleReport, type GscRow } from "@/lib/google/search-console";
import { fixAllProductSeo, recalculateSeoScores } from "./actions";
import { RedirectForm, RedirectRowActions } from "./redirect-tools";
import { requirePermissionPage } from "@/lib/auth/session";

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
  await requirePermissionPage("seo");
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "overview";
  return (
    <>
      <PageHeader
        title="SEO Manager"
        description="Scores and checks are guidance for page quality. They do not guarantee indexing or rankings."
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <TestButton label="Fix SEO for all products" run={fixAllProductSeo} />
            <TestButton label="Recalculate scores" run={recalculateSeoScores} />
          </div>
        }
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
      orderBy: [{ seoScore: "asc" }],
      take: 50,
      select: { id: true, title: true, status: true, seoScore: true, seoIssues: true },
    }),
    db.product.count({ where: { status: "PUBLISHED", OR: [{ seo: null }, { seo: { metaDescription: null } }] } }),
    db.buyingGuide.findMany({ orderBy: [{ seoScore: "asc" }], take: 20, select: { id: true, title: true, status: true, seoScore: true } }),
    Promise.all([db.productSeo, db.categorySeo, db.guideSeo, db.comparisonSeo, db.pageSeo].map((m) => (m as typeof db.productSeo).count({ where: { noindex: true } }))).then((n) => n.reduce((a, b) => a + b, 0)),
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
  const since = daysAgo(30);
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
  const [site, google, seo, lastProduct, publishedProducts, legalPages] = await Promise.all([
    getSettings("site"),
    getSettings("google"),
    getSettings("seo"),
    db.product.findFirst({ where: { status: "PUBLISHED" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    db.product.count({ where: { status: "PUBLISHED" } }),
    db.page.count({ where: { status: "PUBLISHED", slug: { in: ["about", "affiliate-disclosure", "privacy-policy", "terms"] } } }),
  ]);
  const base = (site.url || siteUrl()).replace(/\/$/, "");
  // Each line is checked against the saved settings and database, not assumed.
  const checks: { label: string; ok: boolean; fix: string }[] = [
    { label: "Website URL uses https", ok: site.url.startsWith("https://"), fix: "Website Settings → General → Website URL" },
    { label: "Default meta description", ok: !!seo.defaultMetaDescription, fix: "Website Settings → SEO defaults" },
    { label: "Search engines allowed", ok: !seo.noindexSite, fix: "Turn off “Hide entire site” in Website Settings → SEO defaults" },
    { label: "Google verification tag", ok: !!site.gscVerification, fix: "Website Settings → Tracking & email" },
    { label: "Bing verification tag (optional)", ok: !!site.bingVerification, fix: "Website Settings → Tracking & email" },
    { label: "Contact email", ok: !!site.contactEmail, fix: "Website Settings → General" },
    { label: "About, disclosure, privacy and terms pages published", ok: legalPages === 4, fix: "Pages" },
    { label: "At least one published product", ok: publishedProducts > 0, fix: "All Products" },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">SEO setup checklist</CardTitle>
          <CardDescription>
            Sitemap: <span className="font-mono">{base}/sitemap.xml</span> · Robots: <span className="font-mono">{base}/robots.txt</span> · Share image:{" "}
            <a className="text-primary underline" href={seo.defaultOgImage || `${base}/og-image.png`} target="_blank" rel="noreferrer">
              {seo.defaultOgImage ? "custom" : "generated"}
            </a>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-1.5 text-sm md:grid-cols-2">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2">
                <span className={c.ok ? "text-emerald-700" : "text-amber-700"} aria-hidden>
                  {c.ok ? "✓" : "○"}
                </span>
                <span>
                  {c.label}
                  {c.ok ? null : <span className="block text-xs text-muted-foreground">{c.fix}</span>}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Google Search Console</CardTitle>
          <CardDescription>Verification and property are set in Website Settings → Google &amp; email.</CardDescription>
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
      <SearchPerformance />
    </div>
  );
}

function GscTable({ title, rows, link }: { title: string; rows: GscRow[]; link?: boolean }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data for this period.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{link ? "Page" : "Query"}</TableHead>
              <TableHead className="text-right">Clicks</TableHead>
              <TableHead className="text-right">Impressions</TableHead>
              <TableHead className="text-right">Position</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="max-w-xs truncate">
                  {link ? (
                    <a href={r.key} target="_blank" rel="noreferrer" className="hover:underline">
                      {r.key.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </a>
                  ) : (
                    r.key
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(r.clicks)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(r.impressions)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.position.toFixed(1)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** Live Search Console data (read-only) when a service account is configured. */
async function SearchPerformance() {
  if (!(await searchConsoleConfigured())) {
    return (
      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Search performance</CardTitle>
          <CardDescription>
            Add a Search Console property and service account key in{" "}
            <Link href="/admin/settings/website" className="text-primary underline">
              Website Settings → Google &amp; email
            </Link>{" "}
            to see Google clicks, impressions and top queries here.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }
  let report: Awaited<ReturnType<typeof searchConsoleReport>> | null = null;
  let error: string | null = null;
  try {
    report = await searchConsoleReport(28);
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <Card className="md:col-span-2">
      <CardHeader>
        <CardTitle className="text-base">Search performance (Google, last 28 days)</CardTitle>
        <CardDescription>
          {report ? `${report.property} · ${report.startDate} to ${report.endDate}. Google reports with a 2–3 day delay.` : "Could not load Search Console data."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                ["Clicks", formatNumber(report.totals.clicks)],
                ["Impressions", formatNumber(report.totals.impressions)],
                ["Average CTR", formatPercent(report.totals.ctr)],
                ["Average position", report.totals.position ? report.totals.position.toFixed(1) : "—"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="text-xl font-semibold tabular-nums">{value}</div>
                </div>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <GscTable title="Top queries" rows={report.queries} />
              <GscTable title="Top pages" rows={report.pages} link />
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
