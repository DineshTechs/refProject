/** When Autopilot runs and what it looks for. Pure, so it can be tested without a database. */
import { DEPARTMENTS, TRENDS } from "@/lib/scraper/amazon-list";
import { FLIPKART_DEPARTMENTS, FLIPKART_TRENDS } from "@/lib/scraper/flipkart-list";
import { MYNTRA_DEPARTMENTS, MYNTRA_TRENDS } from "@/lib/scraper/myntra-list";
import { STORES, storesFor, type Store, StoreQuery } from "@/lib/scraper/stores";

const HOUR = 3600_000;
/** India is UTC+5:30 all year. */
const IST = 5.5 * HOUR;

export const FREQUENCIES = [
  { hours: 6, label: "Every 6 hours" },
  { hours: 12, label: "Twice a day" },
  { hours: 24, label: "Every day" },
  { hours: 72, label: "Every 3 days" },
  { hours: 168, label: "Every week" },
] as const;

export type Schedule = {
  /** The schedule counts from this moment. */
  since: string;
  everyHours: number;
  /** Hour of the day in India. */
  hour: number;
};

/** The first run: the next time of day that belongs to the schedule. */
function firstSlot({ since, everyHours, hour }: Schedule): number {
  const from = new Date(since).getTime();
  const step = Math.min(everyHours, 24) * HOUR;
  const anchor = hour * HOUR - IST;
  return anchor + Math.ceil((from - anchor) / step) * step;
}

/** The latest planned time that has passed, or null before the first one. */
export function lastSlot(s: Schedule, now: Date): Date | null {
  const first = firstSlot(s);
  const step = s.everyHours * HOUR;
  const n = Math.floor((now.getTime() - first) / step);
  return n < 0 ? null : new Date(first + n * step);
}

export function nextSlot(s: Schedule, now: Date): Date {
  const last = lastSlot(s, now);
  return new Date(last ? last.getTime() + s.everyHours * HOUR : firstSlot(s));
}

/** One thing to look for: what to ask each store, and in words for a web search. */
export type PlannedSearch = { words: string; from: "keyword" | "season" | "audience" | "trend"; queries: Record<Store, StoreQuery> };

/** Searches per run. Few, because every one is a request a store can block the server for. */
export const MAX_SEARCHES = 5;
const PER_SOURCE = 2;

const rotate = <T>(list: readonly T[], by: number) => (list.length ? [...list.slice(by % list.length), ...list.slice(0, by % list.length)] : []);

function byWords(words: string, from: PlannedSearch["from"]): PlannedSearch {
  const query = { kind: "search", keyword: words, sort: "best" } as const;
  return { words, from, queries: { amazon: { store: "amazon", query }, flipkart: { store: "flipkart", query }, myntra: { store: "myntra", query } } };
}

/** The stores to ask for a search, in order: every search starts with another one. */
export function storeOrder(search: PlannedSearch, stores: readonly Store[], shift: number): Store[] {
  // Every store has its own charts, but not every store sells what a search names.
  const fit = search.from === "trend" ? [...stores] : storesFor(stores, search.words);
  return fit.map((_, i) => fit[(shift + i) % fit.length]);
}

/** What a store was asked for, in words. Each store's charts are about its own departments. */
export function wordsFor(search: PlannedSearch, store: Store): string {
  const { query } = search.queries[store];
  return query.kind === "trend" ? (STORES[store].departments.find((d) => d.key === query.department)?.label.toLowerCase() ?? search.words) : search.words;
}

function byTrend(turn: number): PlannedSearch {
  // Moves to the next department every run, and to the next chart after each round.
  const pick = <T, D>(trends: readonly T[], departments: readonly D[]) => ({
    trend: trends[(turn + Math.floor(turn / departments.length)) % trends.length],
    department: departments[turn % departments.length],
  });
  const a = pick(TRENDS, DEPARTMENTS.filter((d) => d.key));
  const f = pick(FLIPKART_TRENDS, FLIPKART_DEPARTMENTS);
  const m = pick(MYNTRA_TRENDS, MYNTRA_DEPARTMENTS);
  return {
    words: a.department.label.toLowerCase(),
    from: "trend",
    queries: {
      amazon: { store: "amazon", query: { kind: "trend", trend: a.trend.key, department: a.department.key } },
      flipkart: { store: "flipkart", query: { kind: "trend", trend: f.trend.key, department: f.department.key } },
      myntra: { store: "myntra", query: { kind: "trend", trend: m.trend.key, department: m.department.key } },
    },
  };
}

/**
 * The searches of run number `turn`. Every source gets a place before any gets
 * a second one, and each run continues in the lists where the last one stopped.
 */
export function planSearches(sources: { keywords: string[]; season: string[]; audience: string[]; trends: boolean }, turn: number): PlannedSearch[] {
  const next = (list: string[], from: PlannedSearch["from"]) => rotate(list, turn * PER_SOURCE).slice(0, PER_SOURCE).map((w) => byWords(w, from));
  const lists = [next(sources.keywords, "keyword"), next(sources.audience, "audience"), sources.trends ? [byTrend(turn)] : [], next(sources.season, "season")];
  const seen = new Set<string>();
  return Array.from({ length: PER_SOURCE }, (_, i) => lists.flatMap((l) => l[i] ?? []))
    .flat()
    .filter((s) => !seen.has(s.words.toLowerCase()) && seen.add(s.words.toLowerCase()))
    .slice(0, MAX_SEARCHES);
}
