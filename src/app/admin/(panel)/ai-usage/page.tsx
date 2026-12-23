import Link from "next/link";
import { Settings2 } from "lucide-react";
import { providerName } from "@/lib/ai/client";
import { PRICES_CHECKED, PRICE_PAGES } from "@/lib/ai/pricing";
import {
  accountOf,
  accountRemaining,
  BILLING_PAGES,
  dailySeries,
  istStarts,
  OPERATION_LABELS,
  recentCalls,
  sumBy,
  sumGroups,
  trackingStart,
  usageGroups,
  type Remaining,
  type UsageSum,
} from "@/lib/ai/usage-report";
import { parseRange } from "@/lib/analytics/report";
import { requirePermissionPage } from "@/lib/auth/session";
import { getSettings, providerChain } from "@/lib/settings";
import { BarChart } from "@/components/admin/bar-chart";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { BudgetEditor, PriceEditor } from "./editors";

export const metadata = { title: "AI Usage" };

const ACCOUNT_NAMES: Record<string, string> = { anthropic: "Anthropic Claude", openai: "OpenAI", gemini: "Google Gemini" };

/** Dollars, with enough digits to show the cost of a single call. */
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 1 ? 4 : 2 })}`;
/** A cost that leaves out tokens without a known price is marked, never shown as complete. */
const cost = (s: UsageSum) => (s.unpriced && s.cost === 0 ? "Price not known" : `${usd(s.cost)}${s.unpriced ? " +" : ""}`);

function RemainingBody({ r }: { r: Remaining }) {
  const share = r.amount > 0 ? r.left / r.amount : 0;
  const low = share <= 0.2;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums">{usd(r.left)}</span>
        <span className="text-sm text-muted-foreground">
          left of {usd(r.amount)} {r.mode === "monthly" ? "this month" : ""}
        </span>
        {low ? <Badge variant="destructive">{r.left === 0 ? "Used up" : "Running low"}</Badge> : null}
      </div>
      <div className="h-2 rounded-full bg-muted" role="img" aria-label={`${Math.round(share * 100)}% left`}>
        <div className={`h-2 rounded-full ${low ? "bg-destructive" : "bg-primary"}`} style={{ width: `${share * 100}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        Estimate. {usd(r.used)} used since {r.mode === "monthly" ? formatDate(r.since) : formatDateTime(r.since)}.
        {r.tokensLeft !== null ? ` About ${formatNumber(r.tokensLeft)} tokens left at your usual mix.` : ""}
        {r.unpriced ? ` ${formatNumber(r.unpriced)} tokens have no known price and are not taken off.` : ""}
      </p>
    </div>
  );
}

function SumTable({ first, rows }: { first: string; rows: { key: string; label: string; note?: string; sum: UsageSum }[] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No AI calls in this period.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{first}</TableHead>
          <TableHead className="text-right">Requests</TableHead>
          <TableHead className="text-right">Input tokens</TableHead>
          <TableHead className="text-right">Output tokens</TableHead>
          <TableHead className="text-right">Web searches</TableHead>
          <TableHead className="text-right">Est. cost</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            <TableCell>
              {r.label}
              {r.note ? <div className="text-xs text-muted-foreground">{r.note}</div> : null}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatNumber(r.sum.requests)}
              {r.sum.failed ? <div className="text-xs text-muted-foreground">{formatNumber(r.sum.failed)} failed</div> : null}
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(r.sum.prompt)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(r.sum.completion)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatNumber(r.sum.searches)}</TableCell>
            <TableCell className="text-right tabular-nums">{cost(r.sum)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default async function AiUsagePage({ searchParams }: PageProps<"/admin/ai-usage">) {
  await requirePermissionPage("settings");
  const sp = await searchParams;
  const range = parseRange({ days: sp.days });
  const [ai, settings] = await Promise.all([getSettings("ai"), getSettings("aiUsage")]);
  const starts = istStarts(range.to);

  // One card per paying account, in priority order, plus budgets of accounts no longer in the list.
  const chain = providerChain(ai);
  const accounts = [...new Set([...chain.map((p) => accountOf({ provider: p.type, providerId: p.id })), ...Object.keys(settings.budgets)])];

  const [groups, monthGroups, started, recent, remaining] = await Promise.all([
    usageGroups(range),
    usageGroups({ from: starts.month, to: range.to }),
    trackingStart(),
    recentCalls(),
    Promise.all(accounts.map((a) => accountRemaining(a, settings, range.to))),
  ]);
  const { prices } = settings;
  const total = sumGroups(groups, prices);
  const month = sumGroups(monthGroups, prices);
  const todayKey = dailySeries([], prices, { from: range.to, to: range.to })[0].day;
  const today = sumGroups(monthGroups.filter((g) => g.day === todayKey), prices);
  const series = dailySeries(groups, prices, range);
  const byModel = sumBy(groups, prices, (g) => `${g.provider}|${g.model}`);
  const unpricedModels = byModel.filter((m) => m.unpriced).map((m) => m.key.split("|")[1]);
  const accountName = (a: string) => {
    const custom = chain.find((p) => p.type === "openai-compatible" && p.id === a);
    return ACCOUNT_NAMES[a] ?? (custom ? custom.label || providerName(custom) : a);
  };

  return (
    <>
      <PageHeader
        title="AI Usage"
        description="Tokens, paid web searches and estimated cost of every AI call this site makes. Days in IST, costs in US dollars."
        actions={
          <>
            {[7, 30, 90, 365].map((d) => (
              <Button key={d} asChild size="sm" variant={range.days === d ? "default" : "outline"}>
                <Link href={`/admin/ai-usage?days=${d}`}>{d === 365 ? "1 year" : `${d} days`}</Link>
              </Button>
            ))}
            <Button asChild size="sm" variant="outline">
              <Link href="/admin/settings/ai">
                <Settings2 /> AI Settings
              </Link>
            </Button>
          </>
        }
      />

      {!started.first ? (
        <Alert className="mb-4">
          <AlertDescription>No AI calls recorded yet. Usage appears here after the first one.</AlertDescription>
        </Alert>
      ) : !started.full || started.full > started.first ? (
        <Alert className="mb-4">
          <AlertDescription>
            Tokens are counted since {formatDate(started.first)}. Paid web searches and the tokens of failed calls are counted{" "}
            {started.full ? `since ${formatDate(started.full)}` : "from the next AI call on"}, so earlier totals are a little too low.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Tokens", value: formatNumber(total.tokens), sub: `${formatNumber(total.prompt)} in · ${formatNumber(total.completion)} out` },
          { label: "Estimated cost", value: cost(total), sub: `Today ${cost(today)} · this month ${cost(month)}${total.unpriced ? `. + means ${formatNumber(total.unpriced)} tokens have no known price` : ""}` },
          { label: "AI requests", value: formatNumber(total.requests), sub: `${formatNumber(total.failed)} failed` },
          { label: "Paid web searches", value: formatNumber(total.searches), sub: "$10 per 1,000, included in the cost" },
        ].map((k) => (
          <Card key={k.label}>
            <CardHeader>
              <CardDescription>{k.label}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{k.value}</CardTitle>
              <CardDescription className="text-xs">{k.sub}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>

      <h2 className="mb-1 text-lg font-semibold">Remaining</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        An API key for Claude, OpenAI or Gemini cannot read the account balance. Enter it once and this page takes off what the site uses. Use of the same account outside this site is not seen here.
      </p>
      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((a, i) => {
          const r = remaining[i];
          const billing = BILLING_PAGES[a as keyof typeof BILLING_PAGES];
          return (
            <Card key={a}>
              <CardHeader>
                <CardTitle className="text-base">{accountName(a)}</CardTitle>
                {billing ? (
                  <CardDescription>
                    <a href={billing} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                      Open the real balance
                    </a>
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-3">
                {r ? <RemainingBody r={r} /> : <p className="text-sm text-muted-foreground">No balance or budget set.</p>}
                <BudgetEditor key={r ? r.since.toISOString() + r.amount : "none"} account={a} name={accountName(a)} current={r ? { mode: r.mode, amount: r.amount } : null} />
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Tokens per day</CardTitle>
          <CardDescription>Input and output together. Hover a bar for details.</CardDescription>
        </CardHeader>
        <CardContent>
          <BarChart
            label="Tokens"
            compact
            data={series.map(({ day, sum }) => ({ x: day, y: sum.tokens, sub: `${formatNumber(sum.prompt)} in · ${formatNumber(sum.completion)} out · ${sum.requests} requests · ${cost(sum)}` }))}
          />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
            <SumTable
              first="Date"
              rows={series
                .filter((d) => d.sum.requests)
                .reverse()
                .map((d) => ({ key: d.day, label: d.day, sum: d.sum }))}
            />
          </details>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">By feature</CardTitle>
          <CardDescription>What the tokens were used for. Work started from Telegram counts under its feature.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <SumTable first="Feature" rows={sumBy(groups, prices, (g) => g.operation).map((s) => ({ key: s.key, label: OPERATION_LABELS[s.key] ?? s.key, sum: s }))} />
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">By model</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <SumTable
            first="Model"
            rows={byModel.map((s) => {
              const [provider, model] = s.key.split("|");
              return { key: s.key, label: model || "Unknown model", note: ACCOUNT_NAMES[provider] ?? "OpenAI-compatible", sum: s };
            })}
          />
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Prices</CardTitle>
          <CardDescription>
            Costs use the public list prices checked on {formatDate(PRICES_CHECKED)}:{" "}
            {Object.entries(PRICE_PAGES).map(([k, url], i) => (
              <span key={k}>
                {i ? ", " : ""}
                <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                  {ACCOUNT_NAMES[k]}
                </a>
              </span>
            ))}
            . Your bill can differ. If a price changed, a model has none, or you are on a free plan (enter 0), set it here in dollars per million tokens; it then applies to all recorded use.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {unpricedModels.length ? <p className="mb-3 text-sm font-medium">No price known for: {unpricedModels.join(", ")}</p> : null}
          <PriceEditor models={[...new Set([...unpricedModels, ...byModel.map((m) => m.key.split("|")[1]), ...chain.map((p) => p.model)])].filter(Boolean)} custom={prices} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Latest AI calls</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">No AI calls yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Feature</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead className="text-right">Tokens in / out</TableHead>
                  <TableHead className="text-right">Seconds</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatDateTime(c.at)}</TableCell>
                    <TableCell>
                      {OPERATION_LABELS[c.operation] ?? c.operation}
                      {c.searches ? <div className="text-xs text-muted-foreground">{c.searches} web searches</div> : null}
                    </TableCell>
                    <TableCell className="text-xs">{c.model || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(c.prompt)} / {formatNumber(c.completion)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.seconds.toFixed(1)}</TableCell>
                    <TableCell className="max-w-xs">
                      {c.success ? (
                        "OK"
                      ) : (
                        <span className="line-clamp-2 text-xs whitespace-normal text-destructive" title={c.error ?? undefined}>
                          Failed: {c.error ?? "unknown error"}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
