"use client";

import { toast } from "sonner";
import { AlertTriangle, ExternalLink, Lightbulb, Loader2, Sparkles } from "lucide-react";
import { useAdminFetch } from "@/components/admin/csrf";
import { Field } from "@/components/admin/form-fields";
import { useKeptState } from "@/components/admin/kept-state";
import { ImportProgress, type ImportItem } from "@/components/admin/import-progress";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { ListItem } from "@/lib/scraper/amazon-list";
import type { Suggestion } from "@/lib/audience/signals";
import { STORES, type Store } from "@/lib/scraper/stores";

const MAX = 50;
const STORAGE_KEY = "ai-scraper:last";
const SELECT = "h-9 w-full rounded-lg border bg-background px-2 text-sm";

type FindResult = { items: ListItem[]; found: number; existing: number; url: string; error?: undefined } | { blocked: boolean; error: string; url: string; items?: undefined };

/** A summary of visitor activity, or null when this account may not see analytics. */
type Audience = { days: number; needed: number; enough: boolean; actions: { searches: number; clicks: number; views: number; total: number }; top: string[] } | null;

/** The searches are spaced by the server's limit of 6 a minute, so only a few run at once. */
const MAX_INTERESTS = 5;

export function AiScraper({
  categories,
  aiReady,
  canResearch,
  audience,
}: {
  categories: { id: string; name: string }[];
  aiReady: boolean;
  canResearch: boolean;
  audience: Audience;
}) {
  const adminFetch = useAdminFetch();
  const [store, setStore] = useKeptState<Store>("ai-scraper:store", "amazon");
  const [by, setBy] = useKeptState<"search" | "trend" | "audience">("ai-scraper:by", "search");
  const [categoryId, setCategoryId] = useKeptState("ai-scraper:categoryId", "");
  const [keyword, setKeyword] = useKeptState("ai-scraper:keyword", "");
  const [sort, setSort] = useKeptState("ai-scraper:sort", "best");
  const [trend, setTrend] = useKeptState("ai-scraper:trend", "trending");
  const [department, setDepartment] = useKeptState("ai-scraper:department", "");
  const [count, setCount] = useKeptState("ai-scraper:count", "10");
  const [mode, setMode] = useKeptState<"DRAFT" | "PUBLISH">("ai-scraper:mode", "DRAFT");
  const [research, setResearch] = useKeptState("ai-scraper:research", canResearch);
  const [review, setReview] = useKeptState("ai-scraper:review", false);
  const [ideas, setIdeas] = useKeptState<string[]>("ai-scraper:ideas", []);
  const [interests, setInterests] = useKeptState<(Suggestion & { keep: boolean })[]>("ai-scraper:interests", []);
  const [busy, setBusy] = useKeptState<"find" | "import" | "ideas" | null>("ai-scraper:busy", null);
  const [blocked, setBlocked] = useKeptState<{ error: string; url: string; at: number; found: ListItem[] } | null>("ai-scraper:blocked", null);
  const [picks, setPicks] = useKeptState<(ListItem & { keep: boolean })[]>("ai-scraper:picks", []);
  const [batch, setBatch] = useKeptState<ImportItem[]>("ai-scraper:batch", []);

  const { label, sorts, trends, departments, parseList } = STORES[store];
  const changeStore = (next: Store) => {
    // The stores offer different lists, so go back to what the new one has.
    const has = (options: readonly { key: string }[], key: string) => options.some((o) => o.key === key);
    if (!has(STORES[next].sorts, sort)) setSort("best");
    if (!has(STORES[next].trends, trend)) setTrend(STORES[next].trends[0].key);
    if (!has(STORES[next].departments, department)) setDepartment(STORES[next].departments[0].key);
    setStore(next);
    setBlocked(null);
    setPicks([]);
  };

  const limit = Math.min(MAX, Math.max(1, Math.round(Number(count)) || 1));
  const term = keyword.trim() || (categories.find((c) => c.id === categoryId)?.name ?? "");

  const importItems = async (items: ListItem[]) => {
    setBusy("import");
    try {
      const res = await adminFetch<{ results: ImportItem[] }>("/api/admin/ai-scraper/import", {
        method: "POST",
        json: {
          items,
          mode,
          categoryId: (by === "search" && categoryId) || undefined,
          research: canResearch && research,
        },
      });
      setBatch(res.results);
      setPicks([]);
      toast.success(`${res.results.filter((r) => r.jobId).length} products queued. They are done one after another.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** The searches to run. Several visitor interests share the wanted number of products. */
  const queries = () => {
    if (by === "trend") return [{ kind: "trend", trend, department }];
    const terms = by === "audience" ? interests.filter((i) => i.keep).map((i) => i.keyword) : term.length >= 2 ? [term] : [];
    return terms.map((k) => ({ kind: "search", keyword: k, sort }));
  };

  /**
   * Runs the searches from number `at` on. When the store blocks one, it stops
   * there; the pasted page then stands in for that search and the rest go on.
   */
  const find = async (from: { at: number; found: ListItem[] } = { at: 0, found: [] }, pasted?: ListItem[]) => {
    const all = queries();
    if (!all.length) {
      toast.error(by === "audience" ? "Tick at least one idea." : "Choose a category or type a keyword.");
      return;
    }
    setBusy("find");
    setBlocked(null);
    setPicks([]);
    const items = [...from.found];
    let existing = 0;
    try {
      for (let at = from.at; at < all.length && items.length < limit; at++) {
        const share = Math.ceil((limit - items.length) / (all.length - at));
        const r = await adminFetch<FindResult>("/api/admin/ai-scraper/find", {
          method: "POST",
          json: { search: { store, query: all[at] }, limit: Math.min(MAX, share + items.length), pasted: at === from.at ? pasted : undefined },
        });
        if (!r.items) {
          setBlocked({ error: r.error, url: r.url, at, found: items });
          return;
        }
        items.push(...r.items.filter((i) => !items.some((x) => x.asin === i.asin)).slice(0, share));
        existing += r.existing;
      }
      if (!items.length) toast.info(`All ${existing} products found are already on the site.`);
      else if (items.length < limit) toast.info(`Found ${items.length} new products (${existing} are already on the site).`);
    } catch (e) {
      toast.error((e as Error).message);
      return;
    } finally {
      setBusy(null);
    }
    await finish(items);
  };

  const finish = async (items: ListItem[]) => {
    setBlocked(null);
    if (!items.length) return;
    if (review) setPicks(items.map((i) => ({ ...i, keep: true })));
    else await importItems(items);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    // A copied page arrives as HTML; copied page source (Ctrl+U) arrives as text.
    let items = parseList(e.clipboardData.getData("text/html"));
    if (!items.length) items = parseList(e.clipboardData.getData("text/plain"));
    if (!items.length) {
      toast.error(`No products found in what you pasted. Copy the whole ${label} page with Ctrl+A, then Ctrl+C.`);
      return;
    }
    if (blocked) void find(blocked, items.slice(0, 300));
  };

  const getIdeas = async () => {
    setBusy("ideas");
    try {
      setIdeas((await adminFetch<{ ideas: string[] }>("/api/admin/ai-scraper/ideas", { method: "POST", json: { store } })).ideas);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const learn = async () => {
    setBusy("ideas");
    try {
      const { ideas: found } = await adminFetch<{ ideas: Suggestion[] }>("/api/admin/ai-scraper/audience", { method: "POST", json: {} });
      setInterests(found.map((i, n) => ({ ...i, keep: n < 3 })));
      if (!found.length) toast.info("Your visitors' activity did not point to any products yet.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const kept = picks.filter((p) => p.keep);

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">What to find</CardTitle>
          <CardDescription>Products already on the site and paid ads are left out.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field label="Store" htmlFor="ai-store" className="md:max-w-xs">
            <select id="ai-store" className={SELECT} value={store} onChange={(e) => changeStore(e.target.value as Store)} disabled={!!busy}>
              {Object.entries(STORES).map(([key, s]) => (
                <option key={key} value={key}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>

          <Tabs value={by} onValueChange={(v) => {
              setBy(v as typeof by);
              setBlocked(null);
            }}>
            <TabsList>
              <TabsTrigger value="search">Category or keyword</TabsTrigger>
              <TabsTrigger value="trend">Trend</TabsTrigger>
              {audience ? <TabsTrigger value="audience">Audience interest</TabsTrigger> : null}
            </TabsList>
          </Tabs>

          {by === "audience" && audience ? (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                In the last {audience.days} days your visitors made {audience.actions.searches} searches, {audience.actions.clicks} clicks to a store and{" "}
                {audience.actions.views} product, category and guide views. Only totals are used, and searches with contact details or links are left
                out.
              </p>
              {audience.top.length ? (
                <div>
                  <p className="font-medium">Strongest interests so far</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                    {audience.top.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {audience.enough ? (
                <Button type="button" variant="outline" size="sm" onClick={learn} disabled={!!busy}>
                  {busy === "ideas" ? <Loader2 className="animate-spin" /> : <Lightbulb />} {aiReady ? "Let AI learn from this" : "Suggest searches from this"}
                </Button>
              ) : (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  Not enough to learn from yet: {audience.actions.total} of the {audience.needed} visitor actions needed. This tab starts working by itself once more
                  people visit. Until then, use the Trend tab.
                </p>
              )}
              {interests.length ? (
                <fieldset className="space-y-2">
                  <legend className="mb-1 font-medium">Products your visitors are likely to want (pick up to {MAX_INTERESTS})</legend>
                  {interests.map((i) => (
                    <label key={i.keyword} className="flex cursor-pointer items-start gap-2 rounded-md border p-2">
                      <Checkbox
                        className="mt-0.5"
                        checked={i.keep}
                        disabled={!!busy || (!i.keep && interests.filter((x) => x.keep).length >= MAX_INTERESTS)}
                        onCheckedChange={(v) => {
                          setInterests(interests.map((x) => (x.keyword === i.keyword ? { ...x, keep: v === true } : x)));
                          setBlocked(null);
                        }}
                      />
                      <span className="min-w-0">
                        <span className="font-medium">{i.keyword}</span>
                        <span className="block text-xs break-words text-muted-foreground">{i.why.join(" · ")}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </div>
          ) : by === "search" ? (
            <div className="space-y-3">
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Category" htmlFor="ai-category">
                  <select id="ai-category" className={SELECT} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    <option value="">Choose from the keyword</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Keyword (optional with a category)" htmlFor="ai-keyword">
                  <Input id="ai-keyword" value={keyword} maxLength={100} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. room heater" />
                </Field>
                <Field label="Order" htmlFor="ai-sort">
                  <select id="ai-sort" className={SELECT} value={sort} onChange={(e) => setSort(e.target.value)}>
                    {sorts.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {aiReady ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={getIdeas} disabled={!!busy}>
                    {busy === "ideas" ? <Loader2 className="animate-spin" /> : <Lightbulb />} Suggest keywords for this season
                  </Button>
                  {ideas.map((i) => (
                    <Button key={i} type="button" variant={keyword === i ? "default" : "secondary"} size="sm" onClick={() => setKeyword(i)}>
                      {i}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Trend" htmlFor="ai-trend" hint={trends.find((t) => t.key === trend)?.hint}>
                <select id="ai-trend" className={SELECT} value={trend} onChange={(e) => setTrend(e.target.value)}>
                  {trends.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={store === "amazon" ? "Amazon department" : "Type of product"} htmlFor="ai-department" hint="Your site's category is chosen for each product.">
                <select id="ai-department" className={SELECT} value={department} onChange={(e) => setDepartment(e.target.value)}>
                  {departments.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <Field label={`Number of products (up to ${MAX})`} htmlFor="ai-count">
              <Input id="ai-count" type="number" min={1} max={MAX} value={count} onChange={(e) => setCount(e.target.value)} onBlur={() => setCount(String(limit))} />
            </Field>
            <Field
              label="When done"
              htmlFor="ai-mode"
              hint={mode === "PUBLISH" ? `Only products read in full from their ${label} page are published. The rest are saved as drafts.` : undefined}
            >
              <select id="ai-mode" className={SELECT} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="DRAFT">Save for my review</option>
                <option value="PUBLISH">Publish complete products</option>
              </select>
            </Field>
          </div>

          <div className="space-y-2 text-sm">
            {canResearch ? (
              <label className="flex items-start gap-2">
                <Checkbox className="mt-0.5" checked={research} onCheckedChange={(v) => setResearch(v === true)} />
                <span>
                  If {label} blocks a product page, let AI look up its specifications on the web
                  <span className="block text-xs text-muted-foreground">Uses your AI key&apos;s paid web search, up to a few searches per product.</span>
                </span>
              </label>
            ) : null}
            <label className="flex items-center gap-2">
              <Checkbox checked={review} onCheckedChange={(v) => setReview(v === true)} /> Let me pick from the list before importing
            </label>
          </div>

          <Button size="lg" onClick={() => find()} disabled={!!busy || (by === "audience" && !interests.some((i) => i.keep))}>
            {busy === "find" || busy === "import" ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {busy === "find" ? `Searching ${label}…` : busy === "import" ? "Adding products…" : review ? "Find products" : "Find and import"}
          </Button>

          {blocked ? (
            <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <p className="flex gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  {by === "audience" ? `Search ${blocked.at + 1} of ${queries().length}: ` : ""}
                  {blocked.error}
                </span>
              </p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  <a href={blocked.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium underline">
                    Open this {label} page <ExternalLink className="size-3" />
                  </a>{" "}
                  and scroll to the bottom so all products load.
                </li>
                <li>Press Ctrl+A, then Ctrl+C.</li>
                <li>Click the box below and press Ctrl+V. The rest happens automatically.</li>
              </ol>
              <Textarea aria-label={`Paste the ${label} page here`} rows={2} value="" onChange={() => undefined} onPaste={onPaste} disabled={!!busy} placeholder={`Paste the ${label} page here`} />
              {blocked.found.length ? (
                <Button type="button" variant="outline" size="sm" onClick={() => finish(blocked.found)} disabled={!!busy}>
                  Go on with the {blocked.found.length} products found so far
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {picks.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {picks.length} new products found, {kept.length} selected
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="grid gap-2 md:grid-cols-2">
              {picks.map((p) => (
                <li key={p.asin}>
                  <label className={`flex h-full cursor-pointer items-center gap-3 rounded-md border p-2 text-sm ${p.keep ? "" : "opacity-50"}`}>
                    <Checkbox checked={p.keep} onCheckedChange={(v) => setPicks(picks.map((x) => (x.asin === p.asin ? { ...x, keep: v === true } : x)))} />
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image} alt="" className="size-12 shrink-0 object-contain" referrerPolicy="no-referrer" />
                    ) : null}
                    <span className="line-clamp-2">{p.title}</span>
                  </label>
                </li>
              ))}
            </ul>
            <Button onClick={() => importItems(kept)} disabled={!!busy || !kept.length}>
              {busy === "import" ? <Loader2 className="animate-spin" /> : <Sparkles />} Import {kept.length} products
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <ImportProgress items={batch} setItems={setBatch} storageKey={STORAGE_KEY} />
    </div>
  );
}
