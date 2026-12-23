/**
 * What an AI call costs, from the providers' published list prices. Pure (no
 * database), so the usage page and unit tests share the rules. All figures are
 * estimates in US dollars: discounts, free tiers and taxes are not known here.
 */

/** When the prices below were last checked, and where. */
export const PRICES_CHECKED = "2026-12-23";
export const PRICE_PAGES: Record<string, string> = {
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
  openai: "https://developers.openai.com/api/docs/pricing",
  gemini: "https://ai.google.dev/gemini-api/docs/pricing",
};

/** Tokens of one or more calls. `prompt` includes cached tokens. */
export type TokenUsage = { prompt: number; completion: number; cached: number; cacheWrite: number; searches: number };
/** `costUsd` is null when the model's price is not known. */
export type AiUsage = TokenUsage & { costUsd: number | null };

/** US dollars per million tokens. */
type Rates = { input: number; cached: number; output: number };
type Price = Rates & {
  /** Requests with a longer prompt pay `long` for every token. */
  longOver?: number;
  long?: Rates;
  /** A price change already announced. */
  next?: { from: string; rates: Rates };
};

const r = (input: number, cached: number, output: number): Rates => ({ input, cached, output });
/** OpenAI's long-context rates: twice the input and 1.5 times the output price above 272K tokens. */
const oa = (input: number, cached: number, output: number): Price => ({ ...r(input, cached, output), longOver: 272_000, long: r(input * 2, cached * 2, output * 1.5) });

const PRICES: Record<string, Record<string, Price>> = {
  anthropic: {
    "claude-fable-5-2": r(8, 0.2, 40),
    "claude-fable-5-1": r(10, 0.25, 50),
    "claude-fable-5": r(10, 1, 50),
    "claude-opus-5-6": r(4, 0.2, 20),
    "claude-opus-5-5": r(4, 0.2, 20),
    "claude-opus-5": r(5, 0.5, 25),
    "claude-opus-4-8": r(5, 0.5, 25),
    "claude-opus-4-7": r(5, 0.5, 25),
    "claude-opus-4-6": r(5, 0.5, 25),
    "claude-opus-4-5": r(5, 0.5, 25),
    "claude-sonnet-5-6": r(2, 0.1, 10),
    "claude-sonnet-5-5": r(2, 0.1, 10),
    "claude-sonnet-5": r(2, 0.2, 10),
    "claude-sonnet-4-6": r(3, 0.3, 15),
    "claude-sonnet-4-5": r(3, 0.3, 15),
    "claude-haiku-5-5": { ...r(0.1, 0.01, 0.5), longOver: 100_000, long: r(0.5, 0.05, 2.5) },
    "claude-haiku-4-5": r(1, 0.1, 5),
  },
  openai: {
    "gpt-6.3-astra": oa(8, 0.4, 40),
    "gpt-6.2-astra": oa(8, 0.4, 40),
    "gpt-6-astra": oa(10, 1, 50),
    "gpt-6.2-sol": oa(2, 0.1, 10),
    "gpt-6.1-sol": oa(2, 0.1, 10),
    "gpt-6-sol": oa(2, 0.2, 10),
    "gpt-6.1-terra": oa(1, 0.05, 5),
    "gpt-6-luna": oa(0.1, 0.01, 0.5),
    "gpt-5.6-sol": oa(5, 0.5, 30),
    "gpt-5.6-terra": oa(2, 0.2, 12),
    "gpt-5.6-luna": oa(0.2, 0.02, 1.2),
    "gpt-5.5": oa(5, 0.5, 30),
    "gpt-5.4": oa(2.5, 0.25, 15),
    "gpt-5.4-mini": r(0.75, 0.075, 4.5),
    "gpt-5.4-nano": r(0.2, 0.02, 1.25),
    "gpt-5.2": r(1.75, 0.175, 14),
    "gpt-5.1": r(1.25, 0.125, 10),
    "gpt-5-mini": r(0.25, 0.025, 2),
    "gpt-4.1": r(2, 0.5, 8),
    "gpt-4.1-mini": r(0.4, 0.1, 1.6),
    "gpt-4o": r(2.5, 1.25, 10),
    "gpt-4o-mini": r(0.15, 0.075, 0.6),
  },
  gemini: {
    "gemini-4-carbon": r(4, 0.2, 20),
    "gemini-4-neon": r(3, 0.15, 15),
    "gemini-4-hydrogen": r(1.5, 0.075, 7.5),
    "gemini-3.8-flash": { ...r(0.75, 0.075, 3.75), next: { from: "2027-01-01", rates: r(1.5, 0.15, 7.5) } },
    "gemini-3.6-flash": { ...r(0.75, 0.075, 3.75), next: { from: "2027-01-01", rates: r(1.5, 0.15, 7.5) } },
    "gemini-3.5-flash-lite": r(0.3, 0.03, 2.5),
    "gemini-3.1-pro-preview": { ...r(2, 0.2, 12), longOver: 200_000, long: r(4, 0.4, 18) },
    "gemini-3.1-flash-lite": r(0.25, 0.025, 1.5),
    "gemini-3-flash-preview": r(0.5, 0.05, 3),
    "gemini-2.5-pro": { ...r(1.25, 0.125, 10), longOver: 200_000, long: r(2.5, 0.25, 15) },
    "gemini-2.5-flash": r(0.3, 0.03, 2.5),
    "gemini-2.5-flash-lite": r(0.1, 0.01, 0.4),
  },
};

/** Claude and OpenAI both charge $10 per 1,000 web searches, on top of tokens. */
export const SEARCH_USD = 0.01;
/** Writing to the prompt cache costs a quarter more than plain input. */
const CACHE_WRITE = 1.25;

/** "models/gemini-2.5-flash" and "gpt-5-mini-2025-08-07" as listed in the price table. */
export function modelKey(model: string): string {
  return model
    .toLowerCase()
    .replace(/^models\//, "")
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, "");
}

/** List price for a model on a date, or null when it is not in the table. */
export function listPrice(provider: string, model: string, at: Date = new Date()): Price | null {
  const table = PRICES[provider];
  const key = modelKey(model);
  const p = table && Object.hasOwn(table, key) ? table[key] : null;
  if (!p) return null;
  return p.next && at.getTime() >= new Date(`${p.next.from}T00:00:00Z`).getTime() ? p.next.rates : p;
}

/** Estimated cost of one request. Null when the model's price is not known. */
export function requestCost(provider: string, model: string, u: TokenUsage, at?: Date): number | null {
  const p = listPrice(provider, model, at);
  if (!p) return null;
  const rates = p.long && p.longOver && u.prompt > p.longOver ? p.long : p;
  const plain = Math.max(0, u.prompt - u.cached - u.cacheWrite);
  return (plain * rates.input + u.cached * rates.cached + u.cacheWrite * rates.input * CACHE_WRITE + u.completion * rates.output) / 1e6 + u.searches * SEARCH_USD;
}

/** Cost at a price the admin typed in (it replaces the list price). */
export function customCost(price: { input: number; output: number }, u: Pick<TokenUsage, "prompt" | "completion" | "searches">): number {
  return (u.prompt * price.input + u.completion * price.output) / 1e6 + u.searches * SEARCH_USD;
}

/** The usage of one request with its estimated cost. */
export function pricedUsage(provider: string, model: string, u: Partial<TokenUsage>): AiUsage {
  const full: TokenUsage = { prompt: u.prompt ?? 0, completion: u.completion ?? 0, cached: u.cached ?? 0, cacheWrite: u.cacheWrite ?? 0, searches: u.searches ?? 0 };
  return { ...full, costUsd: requestCost(provider, model, full) };
}

export function addUsage(a: AiUsage | undefined, b: AiUsage): AiUsage {
  if (!a) return b;
  return {
    prompt: a.prompt + b.prompt,
    completion: a.completion + b.completion,
    cached: a.cached + b.cached,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    searches: a.searches + b.searches,
    costUsd: a.costUsd === null || b.costUsd === null ? null : a.costUsd + b.costUsd,
  };
}
