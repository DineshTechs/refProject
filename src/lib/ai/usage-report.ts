import "server-only";
import { customCost, modelKey, requestCost, type TokenUsage } from "@/lib/ai/pricing";
import type { Range } from "@/lib/analytics/report";
import { db } from "@/lib/db";
import { asDocs, mDate, rawDate, rawNum } from "@/lib/mongo";
import type { AIProviderType, Settings } from "@/lib/settings";

/**
 * AI usage from the request log. Every call the site makes to an AI provider is
 * logged with its tokens; costs are estimates from list prices. Days are IST.
 */

export const OPERATION_LABELS: Record<string, string> = {
  product_content: "Product pages and SEO",
  guide_content: "Buying guides and gift ideas",
  comparison_content: "Comparisons",
  guide_topics: "Guide topic ideas",
  guide_research: "Guide research (web search)",
  guide_search: "Guide product search words",
  guide_picks: "Guide product picks",
  product_research: "Product details (web search)",
  trend_ideas: "Trend ideas",
  audience_ideas: "Audience interest ideas",
  autopilot_search: "Autopilot (web search)",
  autopilot_picks: "Autopilot product picks",
  autopilot_category: "Autopilot categories",
  autopilot_check: "Autopilot draft checks",
  test: "Connection tests",
};

/** Calls that share a day, feature, account and model. */
export type UsageGroup = TokenUsage & {
  day: string;
  operation: string;
  provider: string;
  providerId: string;
  model: string;
  requests: number;
  failed: number;
  /** Cost stored with the calls; null for calls logged without one. */
  costUsd: number | null;
};

export type CustomPrice = Settings<"aiUsage">["prices"][number];
export type UsageSum = { tokens: number; prompt: number; completion: number; searches: number; requests: number; failed: number; cost: number; /** Tokens of models whose price is not known. */ unpriced: number };

/** Provider accounts pay separately; two entries for the same company count as one account. */
export const accountOf = (p: { provider: string; providerId: string }) => (p.provider === "openai-compatible" ? p.providerId : p.provider);

/** Estimated cost of a group. A price typed in by the admin wins; null when no price is known. */
export function groupCost(g: UsageGroup, prices: CustomPrice[]): number | null {
  const custom = prices.find((p) => modelKey(p.model) === modelKey(g.model));
  if (custom) return customCost(custom, g);
  if (g.costUsd !== null) return g.costUsd;
  if (!g.prompt && !g.completion && !g.searches) return 0;
  // Logged without a cost: several calls together say nothing about prompt length, so use the normal rate.
  const perRequest = { ...g, prompt: g.prompt / g.requests, completion: g.completion / g.requests, cached: g.cached / g.requests, cacheWrite: g.cacheWrite / g.requests, searches: g.searches / g.requests };
  const one = requestCost(g.provider, g.model, perRequest, new Date(`${g.day}T12:00:00+05:30`));
  return one === null ? null : one * g.requests;
}

export function sumGroups(groups: UsageGroup[], prices: CustomPrice[]): UsageSum {
  const s: UsageSum = { tokens: 0, prompt: 0, completion: 0, searches: 0, requests: 0, failed: 0, cost: 0, unpriced: 0 };
  for (const g of groups) {
    const cost = groupCost(g, prices);
    s.prompt += g.prompt;
    s.completion += g.completion;
    s.tokens += g.prompt + g.completion;
    s.searches += g.searches;
    s.requests += g.requests;
    s.failed += g.failed;
    if (cost === null) s.unpriced += g.prompt + g.completion;
    else s.cost += cost;
  }
  return s;
}

/** Sums per key, largest first. */
export function sumBy(groups: UsageGroup[], prices: CustomPrice[], key: (g: UsageGroup) => string): (UsageSum & { key: string })[] {
  const map = new Map<string, UsageGroup[]>();
  for (const g of groups) map.set(key(g), [...(map.get(key(g)) ?? []), g]);
  return [...map].map(([k, list]) => ({ key: k, ...sumGroups(list, prices) })).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || b.requests - a.requests);
}

const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** One entry per IST day of the range, including days without AI calls. */
export function dailySeries(groups: UsageGroup[], prices: CustomPrice[], r: Range) {
  const byDay = new Map(sumBy(groups, prices, (g) => g.day).map((d) => [d.key, d]));
  const out: { day: string; sum: UsageSum }[] = [];
  const last = istDay(r.to);
  for (let t = new Date(`${istDay(r.from)}T00:00:00Z`).getTime(); ; t += 86400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (day > last) return out;
    out.push({ day, sum: byDay.get(day) ?? sumGroups([], prices) });
  }
}

/** Midnight IST today, and on the 1st of this month. */
export function istStarts(now = new Date()) {
  const day = istDay(now);
  return { today: new Date(`${day}T00:00:00+05:30`), month: new Date(`${day.slice(0, 7)}-01T00:00:00+05:30`) };
}

/** Reads the log. `account` limits it to one AI account. */
export async function usageGroups(r: Range, account?: string): Promise<UsageGroup[]> {
  const sum = (field: string) => ({ $sum: { $ifNull: [`$meta.${field}`, 0] } });
  const rows = await db.aPIRequestLog.aggregateRaw({
    pipeline: [
      {
        $match: {
          provider: "AI",
          createdAt: { $gte: mDate(r.from), $lte: mDate(r.to) },
          ...(account ? { $or: [{ "meta.provider": account }, { "meta.provider": "openai-compatible", "meta.providerId": account }] } : {}),
        },
      },
      {
        $group: {
          _id: {
            day: { $dateToString: { format: "%Y-%m-%d", timezone: "Asia/Kolkata", date: "$createdAt" } },
            operation: "$operation",
            provider: "$meta.provider",
            providerId: "$meta.providerId",
            model: "$meta.model",
            priced: { $isNumber: "$meta.costUsd" },
          },
          requests: { $sum: 1 },
          failed: { $sum: { $cond: ["$success", 0, 1] } },
          prompt: sum("prompt"),
          completion: sum("completion"),
          cached: sum("cached"),
          cacheWrite: sum("cacheWrite"),
          searches: sum("searches"),
          costUsd: sum("costUsd"),
        },
      },
    ],
  });
  return asDocs(rows).map((d) => {
    const id = d._id as Record<string, unknown>;
    return {
      day: String(id.day),
      operation: String(id.operation),
      provider: String(id.provider ?? ""),
      providerId: String(id.providerId ?? ""),
      model: String(id.model ?? ""),
      requests: rawNum(d.requests),
      failed: rawNum(d.failed),
      prompt: rawNum(d.prompt),
      completion: rawNum(d.completion),
      cached: rawNum(d.cached),
      cacheWrite: rawNum(d.cacheWrite),
      searches: rawNum(d.searches),
      costUsd: id.priced === true ? rawNum(d.costUsd) : null,
    };
  });
}

/** First logged AI call, and the first one that also recorded paid searches and failed calls. */
export async function trackingStart(): Promise<{ first: Date | null; full: Date | null }> {
  const firstWhere = async (match: object) => {
    const rows = asDocs(
      await db.aPIRequestLog.aggregateRaw({ pipeline: [{ $match: { provider: "AI", ...match } }, { $sort: { createdAt: 1 } }, { $limit: 1 }, { $project: { createdAt: 1 } }] }),
    );
    return rows[0] ? rawDate(rows[0].createdAt) : null;
  };
  const [first, full] = await Promise.all([firstWhere({}), firstWhere({ "meta.searches": { $exists: true } })]);
  return { first, full };
}

export type Remaining = {
  mode: "credit" | "monthly";
  amount: number;
  since: Date;
  used: number;
  /** Never below zero. */
  left: number;
  /** Tokens the rest would buy at the average price since `since`; null before there is use. */
  tokensLeft: number | null;
  /** Used tokens with no known price: the rest is then too high. */
  unpriced: number;
};

/** What is left of a budget, given the use since it started counting. */
export function remainingOf(budget: Settings<"aiUsage">["budgets"][string], since: Date, used: UsageSum): Remaining {
  const left = Math.max(0, budget.amount - used.cost);
  const pricedTokens = used.tokens - used.unpriced;
  return {
    mode: budget.mode,
    amount: budget.amount,
    since,
    used: used.cost,
    left,
    tokensLeft: used.cost > 0 && pricedTokens > 0 ? Math.floor((left / used.cost) * pricedTokens) : null,
    unpriced: used.unpriced,
  };
}

export async function accountRemaining(account: string, settings: Settings<"aiUsage">, now = new Date()): Promise<Remaining | null> {
  const budget = Object.hasOwn(settings.budgets, account) ? settings.budgets[account] : null;
  if (!budget) return null;
  const since = budget.mode === "monthly" ? istStarts(now).month : new Date(budget.since);
  return remainingOf(budget, since, sumGroups(await usageGroups({ from: since, to: now }, account), settings.prices));
}

/** Where each company shows the real balance. */
export const BILLING_PAGES: Partial<Record<AIProviderType, string>> = {
  anthropic: "https://platform.claude.com/spending/billing",
  openai: "https://platform.openai.com/settings/organization/billing/overview",
  gemini: "https://aistudio.google.com/usage",
};

export async function recentCalls(take = 25) {
  const rows = await db.aPIRequestLog.findMany({ where: { provider: "AI" }, orderBy: { createdAt: "desc" }, take });
  return rows.map((row) => {
    const m = (row.meta ?? {}) as Record<string, unknown>;
    const n = (k: string) => (typeof m[k] === "number" ? (m[k] as number) : 0);
    return {
      id: row.id,
      at: row.createdAt,
      operation: row.operation,
      model: typeof m.model === "string" ? m.model : "",
      success: row.success,
      error: row.errorMessage,
      seconds: row.durationMs / 1000,
      prompt: n("prompt"),
      completion: n("completion"),
      searches: n("searches"),
    };
  });
}
