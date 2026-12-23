"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ExternalLink, Loader2, RotateCw, Search, Sparkles, Trash2 } from "lucide-react";
import { useAdminFetch } from "@/components/admin/csrf";
import { Field } from "@/components/admin/form-fields";
import { useKeptState } from "@/components/admin/kept-state";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AutoGuideStatus } from "@/lib/guides/auto";
import { parseTopic, type GuideTopic } from "@/lib/guides/topic";
import { readPictures } from "@/lib/guides/web-products";
import { withinBudget } from "@/lib/scraper/list-prices";
import { STORES, type Store } from "@/lib/scraper/stores";

const API = "/api/admin/auto-guides";
const MAX = 10;
const SELECT = "h-9 w-full rounded-lg border bg-background px-2 text-sm";
const STORE_ORDER: Record<string, Store[]> = { both: ["amazon", "flipkart"], amazon: ["amazon"], flipkart: ["flipkart"] };
const ACTIVE = ["QUEUED", "RUNNING"];

type GuideRow = AutoGuideStatus["guides"][number];

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export function AutoGuides({ initial, aiReady, canSearch }: { initial: AutoGuideStatus; aiReady: boolean; canSearch: boolean }) {
  const adminFetch = useAdminFetch();
  const [status, setStatus] = useState(initial);
  const [chosen, setChosen] = useKeptState<string[]>("auto-guides:chosen", []);
  const [own, setOwn] = useKeptState("auto-guides:own", "");
  const [stores, setStores] = useState("both");
  const [count, setCount] = useState("5");
  const [publish, setPublish] = useState(false);
  const [busy, setBusy] = useState(false);

  const { search, guides } = status;
  const working = search.running || guides.some((g) => ACTIVE.includes(g.status));

  const refresh = useCallback(async () => {
    try {
      setStatus(await adminFetch<AutoGuideStatus>(API));
    } catch {
      /* try again on the next tick */
    }
  }, [adminFetch]);

  // Going back to this page can show an older copy of it, so ask once on arrival.
  useEffect(() => {
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [refresh]);
  useEffect(() => {
    if (!working) return;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [working, refresh]);

  /** Sends an action and reloads the lists. Returns the answer, or null after showing the error. */
  const send = async <T,>(json: object): Promise<T | null> => {
    setBusy(true);
    try {
      const res = await adminFetch<T>(API, { method: "POST", json });
      await refresh();
      return res;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const lines = own.split("\n").map((l) => l.trim()).filter(Boolean);
  const unread = lines.filter((l) => !parseTopic(l));
  const topics: GuideTopic[] = [...search.topics.filter((t) => chosen.includes(t.title) && !t.covered), ...lines.flatMap((l) => parseTopic(l) ?? [])].map(({ product, budget }) => ({ product, budget }));

  const create = async () => {
    const n = Math.min(10, Math.max(3, Math.round(Number(count)) || 5));
    const r = await send<{ started: number; skipped: string[] }>({ action: "create", topics, stores: STORE_ORDER[stores], count: n, publish });
    if (!r) return;
    if (r.started) toast.success(`${r.started} guide${r.started === 1 ? "" : "s"} started. You can leave this page.`);
    if (r.skipped.length) toast.info(`Already on the site or being made: ${r.skipped.join(", ")}`);
    setChosen([]);
    setOwn(unread.join("\n"));
  };

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Choose topics</CardTitle>
          <CardDescription>
            {canSearch ? "Searches the web for the budget guides people in India look for now. Uses your AI key's paid web search." : "AI suggests budget guides for this season. These are its own ideas, not web search results."} Guides you already have
            are marked.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => send({ action: "search" })} disabled={busy || search.running || !aiReady}>
              {search.running ? <Loader2 className="animate-spin" /> : <Search />} {search.running ? "Searching…" : canSearch ? "Search latest" : "Suggest latest topics"}
            </Button>
            {search.at ? (
              <span className="text-xs text-muted-foreground" suppressHydrationWarning>
                Last search: {new Date(search.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                {search.searched ? "" : " (AI suggestions, not searched on the web)"}
              </span>
            ) : null}
          </div>
          {search.error ? <p className="text-sm text-red-600">{search.error}</p> : null}

          {search.topics.length ? (
            <fieldset disabled={busy}>
              <legend className="mb-2 text-sm font-medium">Topics found (pick up to {MAX})</legend>
              <div className="grid gap-2 md:grid-cols-2">
                {search.topics.map((t) => {
                  const on = chosen.includes(t.title) && !t.covered;
                  return (
                    <label key={t.title} className={`flex items-start gap-2 rounded-md border p-2 text-sm ${t.covered ? "opacity-60" : "cursor-pointer"}`}>
                      <Checkbox
                        className="mt-0.5"
                        checked={on}
                        disabled={t.covered || (!on && topics.length >= MAX)}
                        onCheckedChange={(v) => setChosen(v === true ? [...chosen, t.title] : chosen.filter((x) => x !== t.title))}
                      />
                      <span className="min-w-0">
                        <span className="font-medium">{t.title}</span>
                        <span className="block text-xs text-muted-foreground">{t.covered ? "Already made or being made" : t.why}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <Sources urls={search.sources} />
            </fieldset>
          ) : null}

          <Field label="Or type your own, one per line" htmlFor="ag-own" hint={unread.length ? undefined : "Write the product and the budget, e.g. best tab under 15000"}>
            <Textarea id="ag-own" rows={3} value={own} onChange={(e) => setOwn(e.target.value)} placeholder={"best tab under 15000\ngaming laptop under 50000"} />
          </Field>
          {unread.length ? <p className="text-sm text-red-600">Add a budget, such as “under 15000”, to: {unread.join(", ")}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Create the guides</CardTitle>
          <CardDescription>
            {canSearch
              ? "The products come from what current guides on the web recommend, with the ASIN taken from the pages found, and from the store's own search within the budget."
              : "The products come from the store's own search within the budget. If the store blocks the server, you paste its page once per guide."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Store" htmlFor="ag-store">
              <select id="ag-store" className={SELECT} value={stores} onChange={(e) => setStores(e.target.value)}>
                <option value="both">Amazon, then Flipkart</option>
                <option value="amazon">Amazon only</option>
                <option value="flipkart">Flipkart only</option>
              </select>
            </Field>
            <Field label="Products per guide (3 to 10)" htmlFor="ag-count">
              <Input id="ag-count" type="number" min={3} max={10} value={count} onChange={(e) => setCount(e.target.value)} />
            </Field>
            <Field label="When done" htmlFor="ag-mode" hint={publish ? "Goes live only if every product was read in full from its store page. Otherwise it waits as a draft." : undefined}>
              <select id="ag-mode" className={SELECT} value={publish ? "PUBLISH" : "DRAFT"} onChange={(e) => setPublish(e.target.value === "PUBLISH")}>
                <option value="DRAFT">Save for my review</option>
                <option value="PUBLISH">Publish complete guides</option>
              </select>
            </Field>
          </div>
          <Button size="lg" onClick={create} disabled={busy || !aiReady || !topics.length || topics.length > MAX}>
            {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Create {topics.length || ""} guide{topics.length === 1 ? "" : "s"}
          </Button>
          {topics.length > MAX ? <p className="text-sm text-red-600">Choose up to {MAX} at a time.</p> : null}
        </CardContent>
      </Card>

      {guides.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Guides</CardTitle>
            <CardDescription>Each takes a few minutes. The work goes on in the background if you leave this page.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {guides.map((g) => (
                <GuideItem key={g.id} g={g} busy={busy} send={send} />
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Sources({ urls }: { urls: string[] }) {
  if (!urls.length) return null;
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      Sources:{" "}
      {urls.map((u, i) => (
        <span key={u}>
          {i ? ", " : ""}
          <a href={u} target="_blank" rel="noopener noreferrer" className="underline">
            {hostOf(u)}
          </a>
        </span>
      ))}
    </p>
  );
}

function GuideItem({ g, busy, send }: { g: GuideRow; busy: boolean; send: <T>(json: object) => Promise<T | null> }) {
  const active = ACTIVE.includes(g.status);
  const live = g.guide?.status === "PUBLISHED";
  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {g.guide ? (
          <Link href={`/admin/guides/${g.guide.id}`} className="font-medium hover:underline">
            {g.title}
          </Link>
        ) : (
          <span className="font-medium">{g.title}</span>
        )}
        {active ? (
          <span className="flex items-center gap-1 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {g.step}…
          </span>
        ) : g.guide ? (
          <>
            <StatusBadge value={g.guide.status} /> <ScoreBadge score={g.guide.seoScore} />
            <span className="text-xs text-muted-foreground">
              {g.guide.products} products{g.guide.drafts ? `, ${g.guide.drafts} still drafts` : ""}
            </span>
          </>
        ) : (
          <StatusBadge value={g.blocked ? "NEEDS_YOU" : g.status} />
        )}
        <span className="ml-auto flex flex-wrap gap-2">
          {g.guide ? (
            <Button asChild size="sm" variant="outline">
              {live ? (
                <a href={`/guides/${g.guide.slug}`} target="_blank">
                  View <ExternalLink />
                </a>
              ) : (
                <Link href={`/admin/guides/${g.guide.id}`}>Review</Link>
              )}
            </Button>
          ) : null}
          {g.guide && !live ? (
            <Button size="sm" disabled={busy || g.guide.noPicture.length > 0} onClick={async () => (await send({ action: "publish", id: g.guide!.id })) && toast.success("Guide published")}>
              Publish{g.guide.drafts ? ` with its ${g.guide.drafts} products` : ""}
            </Button>
          ) : null}
          {!active && !g.guide ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => send({ action: "retry", id: g.id })}>
              <RotateCw /> Try again
            </Button>
          ) : null}
          <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={`Remove ${g.title} from this list`} title="Remove from this list" onClick={() => send({ action: "remove", id: g.id })}>
            <Trash2 />
          </Button>
        </span>
      </div>
      {g.error ? <p className="text-red-600">{g.error}</p> : null}
      {g.guide?.noPicture.length ? <Pictures guideId={g.guide.id} products={g.guide.noPicture} busy={busy} send={send} /> : null}
      {g.blocked ? <Blocked id={g.id} blocked={g.blocked} busy={busy} send={send} /> : null}
      {g.notes.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {g.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
      <Sources urls={g.sources} />
    </li>
  );
}

const searchUrl = (store: Store, words: string) =>
  store === "flipkart" ? `https://www.flipkart.com/search?q=${encodeURIComponent(words)}` : `https://www.amazon.in/s?k=${encodeURIComponent(words)}`;

/** Products known only from a web search have no picture, and a product needs one to be published. */
function Pictures({
  guideId,
  products,
  busy,
  send,
}: {
  guideId: string;
  products: NonNullable<GuideRow["guide"]>["noPicture"];
  busy: boolean;
  send: <T>(json: object) => Promise<T | null>;
}) {
  const onPaste = async (e: React.ClipboardEvent) => {
    e.preventDefault();
    const images = readPictures(e.clipboardData.getData("text/html") || e.clipboardData.getData("text/plain"), products);
    if (!images.length) toast.error("No picture of these products in what you pasted. Copy the whole page with Ctrl+A, then Ctrl+C.");
    else if (await send({ action: "pictures", id: guideId, images })) toast.success(`${images.length} picture${images.length === 1 ? "" : "s"} added`);
  };
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <p>
        {products.length === 1 ? "One product needs" : `${products.length} products need`} a picture before this guide can go live. Open each search below, press Ctrl+A and Ctrl+C there, then
        paste in the box.
      </p>
      <ul className="list-disc space-y-0.5 pl-5">
        {products.map((p) => (
          <li key={p.id}>
            <a href={searchUrl(p.store, p.model)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
              {p.model} <ExternalLink className="size-3 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
      <Textarea aria-label="Paste the store page for pictures" rows={1} value="" onChange={() => undefined} onPaste={onPaste} disabled={busy} placeholder="Paste the store page here" />
    </div>
  );
}

/** The store blocked the server and the web search gave too few ASINs: the admin supplies the store page or product links. */
function Blocked({ id, blocked, busy, send }: { id: string; blocked: NonNullable<GuideRow["blocked"]>; busy: boolean; send: <T>(json: object) => Promise<T | null> }) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const { label, parseList } = STORES[blocked.store];
  const given = Object.entries(links).flatMap(([model, url]) => (url.trim() ? [{ model, url: url.trim() }] : []));

  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    // A copied page arrives as HTML; copied page source (Ctrl+U) arrives as text.
    const html = [e.clipboardData.getData("text/html"), e.clipboardData.getData("text/plain")].find((h) => parseList(h).length);
    if (!html) {
      toast.error(`No products found in what you pasted. Copy the whole ${label} page with Ctrl+A, then Ctrl+C.`);
      return;
    }
    const items = blocked.max ? withinBudget(parseList(html), html, blocked.max) : parseList(html);
    if (!items.length) toast.error("Every product on that page is above the budget. Use the link in step 1, which sets the price limit.");
    else void send({ action: "paste", id, items: items.slice(0, 60) });
  };

  return (
    <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <p className="flex gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>
          {blocked.error.replace(/[.\s]*$/, ".")} {blocked.found.length ? `The web search gave the store link of only one product (${blocked.found.join(", ")}).` : blocked.searched ? "The web search gave too few store links." : ""}{" "}
          {blocked.models.length ? "Do one of these to go on:" : "To go on:"}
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
      <Textarea aria-label={`Paste the ${label} page here`} rows={2} value="" onChange={() => undefined} onPaste={onPaste} disabled={busy} placeholder={`Paste the ${label} page here`} />
      {blocked.models.length ? (
        <details>
          <summary className="cursor-pointer font-medium">Or paste the links of recommended products</summary>
          <div className="mt-2 space-y-2">
            {blocked.models.map((m) => (
              <div key={m} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr]">
                <a
                  href={searchUrl(blocked.store, m)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  {m} <ExternalLink className="size-3 shrink-0" />
                </a>
                <Input aria-label={`Link or ASIN of ${m}`} placeholder="Product link or ASIN" value={links[m] ?? ""} onChange={(e) => setLinks({ ...links, [m]: e.target.value })} className="bg-background text-foreground" />
              </div>
            ))}
            <Button size="sm" disabled={busy || blocked.found.length + given.length < 2} onClick={() => send({ action: "links", id, links: given })}>
              Go on with these products
            </Button>
          </div>
        </details>
      ) : null}
    </div>
  );
}
