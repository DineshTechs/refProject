/**
 * Turns the site's own visit records into a ranked list of what visitors are
 * interested in. Pure, so the ranking can be tested without a database.
 */

export type SignalKind = "search" | "product" | "category" | "guide";

/** One thing visitors showed interest in. `detail` is the evidence, in words an admin can check. */
export type Signal = { id: string; kind: SignalKind; label: string; detail: string; score: number };

/**
 * `count` is how often something happened, `recent` the same with old activity
 * fading (half as much every two weeks).
 */
export type Tally = { count: number; recent: number };

export type Activity = {
  searches: (Tally & { query: string; results: number })[];
  products: { title: string; category: string | null; views: Tally; clicks: Tally }[];
  categories: { name: string; productCount: number; views: Tally }[];
  guides: { title: string; views: Tally }[];
};

/** Fewer actions than this say more about chance than about interest. */
export const MIN_ACTIONS = 30;

// A click to the store or a typed search says more than opening a page.
const WEIGHT = { search: 4, click: 5, categoryView: 2, view: 1 };
/** A search the site could hardly answer is a gap to fill. */
const FEW_RESULTS = 3;
const GAP_BONUS = 1.5;
const MAX_SIGNALS = { search: 25, product: 15, category: 10, guide: 5 };

/** A visitor's search as a product idea, or null when it is not one (contact details, links, code, noise). */
export function cleanSearchTerm(raw: string): string | null {
  const q = raw.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
  if (q.length < 3 || q.length > 60 || !/\p{L}{2}/u.test(q)) return null;
  if (/[@<>{}\\=;]|https?:|www\.|\.(com|in|net|org|ru|xyz)\b/.test(q)) return null;
  // Phone, card and order numbers, also when written with spaces or dashes.
  if (/\d(?:[\s().+-]*\d){6,}/.test(q)) return null;
  return q;
}

const times = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

export function countActions(a: Activity) {
  const sum = (list: Tally[]) => list.reduce((n, t) => n + t.count, 0);
  const searches = sum(a.searches.filter((s) => cleanSearchTerm(s.query)));
  const clicks = sum(a.products.map((p) => p.clicks));
  const views = sum([...a.products.map((p) => p.views), ...a.categories.map((c) => c.views), ...a.guides.map((g) => g.views)]);
  return { searches, clicks, views, total: searches + clicks + views };
}

export function rankSignals(a: Activity): Signal[] {
  const out: Omit<Signal, "id">[] = [];

  const searches = new Map<string, Tally & { results: number }>();
  for (const s of a.searches) {
    const q = cleanSearchTerm(s.query);
    if (!q) continue;
    const old = searches.get(q) ?? { count: 0, recent: 0, results: 0 };
    searches.set(q, { count: old.count + s.count, recent: old.recent + s.recent, results: Math.max(old.results, s.results) });
  }
  for (const [q, s] of searches) {
    const found = s.results === 0 ? "nothing found" : times(s.results, "product") + " found";
    out.push({ kind: "search", label: q, detail: `Searched "${q}" ${times(s.count, "time")}, ${found}`, score: s.recent * WEIGHT.search * (s.results < FEW_RESULTS ? GAP_BONUS : 1) });
  }

  const byCategory = new Map<string, number>();
  for (const p of a.products) {
    const score = p.clicks.recent * WEIGHT.click + p.views.recent * WEIGHT.view;
    if (p.category) byCategory.set(p.category, (byCategory.get(p.category) ?? 0) + score);
    out.push({ kind: "product", label: p.title, detail: `${p.title}: ${times(p.clicks.count, "store click")}, ${times(p.views.count, "view")}`, score });
  }
  for (const c of a.categories) {
    // Its products count for half here, because they are also listed themselves.
    const score = c.views.recent * WEIGHT.categoryView + (byCategory.get(c.name) ?? 0) / 2;
    out.push({ kind: "category", label: c.name, detail: `${c.name}: ${c.views.count ? times(c.views.count, "category view") : "interest in its products"}, ${times(c.productCount, "product")} on the site`, score });
  }
  for (const g of a.guides) out.push({ kind: "guide", label: g.title, detail: `Guide "${g.title}": ${times(g.views.count, "view")}`, score: g.views.recent * WEIGHT.view });

  const ranked = out.filter((s) => s.score > 0).sort((x, y) => y.score - x.score);
  return (Object.keys(MAX_SIGNALS) as SignalKind[])
    .flatMap((kind) => ranked.filter((s) => s.kind === kind).slice(0, MAX_SIGNALS[kind]))
    .sort((x, y) => y.score - x.score)
    .map((s, i) => ({ ...s, id: `s${i + 1}` }));
}

export type Suggestion = { keyword: string; why: string[] };

/**
 * Checks the AI's ideas against the signals it was given: one that points to no
 * real signal is dropped, and the order comes from the visitors, not the AI.
 */
export function checkIdeas(raw: unknown, signals: Signal[]): Suggestion[] {
  const byId = new Map(signals.map((s) => [s.id, s]));
  const best = new Map<string, { signals: Set<Signal> }>();
  for (const idea of Array.isArray(raw) ? (raw as { search?: unknown; signals?: unknown }[]) : []) {
    const keyword = typeof idea?.search === "string" ? cleanSearchTerm(idea.search) : null;
    const from = (Array.isArray(idea?.signals) ? idea.signals : []).map((id) => byId.get(String(id))).filter((s): s is Signal => !!s);
    if (!keyword || !from.length) continue;
    const entry = best.get(keyword) ?? { signals: new Set<Signal>() };
    for (const s of from) entry.signals.add(s);
    best.set(keyword, entry);
  }
  return [...best.entries()]
    .map(([keyword, { signals: used }]) => {
      const list = [...used].sort((a, b) => b.score - a.score);
      return { keyword, why: list.slice(0, 3).map((s) => s.detail), score: list.reduce((n, s) => n + s.score, 0) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(({ keyword, why }) => ({ keyword, why }));
}

/** Without an AI key: what visitors typed, then the categories they look at. */
export function plainIdeas(signals: Signal[]): Suggestion[] {
  const pick = (kind: SignalKind) => signals.filter((s) => s.kind === kind).map((s) => ({ keyword: s.label.toLowerCase(), why: [s.detail] }));
  const seen = new Set<string>();
  return [...pick("search"), ...pick("category")].filter((i) => !seen.has(i.keyword) && seen.add(i.keyword)).slice(0, 10);
}
