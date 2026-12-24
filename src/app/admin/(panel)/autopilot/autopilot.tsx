"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ExternalLink, Loader2, Play, Save, Square } from "lucide-react";
import { useAdminFetch } from "@/components/admin/csrf";
import { Field } from "@/components/admin/form-fields";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { MAX_CHECKS } from "@/lib/autopilot/draft-rules";
import { BAD_SEO, MAX_REPAIRS, MAX_SEO_TRIES } from "@/lib/autopilot/repair";
import { FREQUENCIES } from "@/lib/autopilot/plan";
import type { AutopilotStatus } from "@/lib/autopilot/run";
import { STORES, type Store } from "@/lib/scraper/stores";
import type { Settings } from "@/lib/settings";

const API = "/api/admin/autopilot";
const SELECT = "h-9 w-full rounded-lg border bg-background px-2 text-sm";
const ACTIVE = ["QUEUED", "RUNNING"];
const STORE_CHOICES: Record<string, Store[]> = { both: ["amazon", "flipkart"], amazon: ["amazon"], flipkart: ["flipkart"] };

type Form = Omit<Settings<"autopilot">, "adminId" | "since" | "fixSince" | "deleteSince" | "hold">;
type Run = AutopilotStatus["runs"][number];

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "am" : "pm"}`;
const clamp = (v: string, min: number, max: number, fallback: number) => Math.min(max, Math.max(min, Math.round(Number(v)) || fallback));

export function Autopilot({
  initial,
  initialStatus,
  aiReady,
  canSearch,
  apiReady,
  mayUseAudience,
  telegramLinked,
}: {
  initial: Form;
  initialStatus: AutopilotStatus;
  aiReady: boolean;
  canSearch: boolean;
  apiReady: boolean;
  mayUseAudience: boolean;
  telegramLinked: boolean;
}) {
  const adminFetch = useAdminFetch();
  const [status, setStatus] = useState(initialStatus);
  const [form, setForm] = useState(initial);
  const [keywords, setKeywords] = useState(initial.keywords.join("\n"));
  const [perRun, setPerRun] = useState(String(initial.perRun));
  const [perCheck, setPerCheck] = useState(String(initial.draftsPerRun));
  const [days, setDays] = useState(String(initial.deleteAfterDays));
  const [limit, setLimit] = useState(String(initial.monthlyLimit));
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Form>) => setForm({ ...form, ...change });

  const active = status.runs.find((r) => ACTIVE.includes(r.status));
  const working = !!active;
  const count = clamp(perRun, 1, 20, 5);

  const refresh = useCallback(async () => {
    try {
      setStatus(await adminFetch<AutopilotStatus>(API));
    } catch {
      /* try again on the next tick */
    }
  }, [adminFetch]);

  useEffect(() => {
    const t = setInterval(refresh, working ? 4000 : 60_000);
    return () => clearInterval(t);
  }, [working, refresh]);

  const send = async (json: object): Promise<boolean> => {
    setBusy(true);
    try {
      setStatus(await adminFetch<AutopilotStatus>(API, { method: "POST", json }));
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async (change: Partial<Form> = {}) => {
    const settings: Form = {
      ...form,
      ...change,
      keywords: [...new Set(keywords.split("\n").map((k) => k.trim()).filter((k) => k.length >= 2))].slice(0, 50),
      perRun: count,
      draftsPerRun: clamp(perCheck, 1, 30, 10),
      deleteAfterDays: clamp(days, 1, 365, 7),
      monthlyLimit: clamp(limit, 1, 10_000, 10),
    };
    if (!(await send({ action: "save", settings }))) return false;
    setForm(settings);
    setKeywords(settings.keywords.join("\n"));
    setPerRun(String(settings.perRun));
    setPerCheck(String(settings.draftsPerRun));
    setDays(String(settings.deleteAfterDays));
    setLimit(String(settings.monthlyLimit));
    return true;
  };

  const toggle = async (key: "enabled" | "fixDrafts", on: boolean) => {
    if (await save({ [key]: on })) toast.success(`${key === "enabled" ? "Adding new products" : "Fixing drafts"} is ${on ? "on" : "off"}.`);
  };
  const runNow = async (part: Run["part"]) => {
    if ((await save()) && (await send({ action: "run", part }))) toast.success("Started. You can leave this page.");
  };
  const saveButton = (
    <Button onClick={async () => (await save()) && toast.success("Saved.")} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <Save />} Save settings
    </Button>
  );
  const head = (part: Run["part"], key: "enabled" | "fixDrafts", title: string, text: string) => (
    <CardHeader>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <label className="flex cursor-pointer items-center gap-3">
          <Switch checked={form[key]} onCheckedChange={(on) => toggle(key, on)} disabled={busy || (!aiReady && !form[key])} aria-label={title} />
          <CardTitle className="text-base">{title}</CardTitle>
        </label>
        <span className="text-sm text-muted-foreground">{status.nextRun[part] ? `Next run: ${when(status.nextRun[part])}` : "Off"}</span>
        <Button className="ml-auto" variant="outline" size="sm" onClick={() => runNow(part)} disabled={busy || working || !aiReady}>
          <Play /> Run once now
        </Button>
      </div>
      <CardDescription>{text}</CardDescription>
    </CardHeader>
  );

  return (
    <div className="grid gap-4">
      {active ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 text-sm">
            <Loader2 className="size-4 animate-spin" /> {active.part === "new" ? "New products" : "Fix drafts"}: {active.step}
            <Button className="ml-auto" variant="outline" size="sm" onClick={() => send({ action: "stop" })} disabled={busy}>
              <Square /> Stop this run
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        {head("new", "enabled", "New products", "Finds products on Amazon India and Flipkart, picks the good ones, collects their details, writes the content and fixes the SEO. Products already on the site, accessories, duplicates and drafts it deleted before are left out.")}
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-4">
            <When id="ap" every={form.everyHours} hour={form.hour} onChange={(everyHours, hour) => set({ everyHours, hour })} />
            <Field label="Products per run (up to 20)" htmlFor="ap-count" hint={`At most ${Math.round((count * 720) / form.everyHours)} in 30 days`}>
              <Input id="ap-count" type="number" min={1} max={20} value={perRun} onChange={(e) => setPerRun(e.target.value)} />
            </Field>
            <Field label="Store" htmlFor="ap-store">
              <select id="ap-store" className={SELECT} value={form.stores.length > 1 ? "both" : form.stores[0]} onChange={(e) => set({ stores: STORE_CHOICES[e.target.value] })}>
                <option value="both">Amazon and Flipkart</option>
                <option value="amazon">Amazon</option>
                <option value="flipkart">Flipkart</option>
              </select>
            </Field>
          </div>

          <fieldset className="space-y-3 text-sm">
            <legend className="mb-2 font-medium">Where ideas come from</legend>
            <Choice checked={form.trends} onChange={(trends) => set({ trends })} label="Trends" text="Trending, best-selling and new products, a different department each run." />
            <Choice checked={form.season} onChange={(season) => set({ season })} label="Season and festivals" text="AI suggests what people in India are about to look for." />
            {mayUseAudience ? <Choice checked={form.audience} onChange={(audience) => set({ audience })} label="Audience interest" text="What your visitors look at, click and search for. Starts working once there are enough visits." /> : null}
            <Field label="Your own categories or keywords (optional, one per line)" htmlFor="ap-keywords" hint="Each run takes the next two from the list.">
              <Textarea id="ap-keywords" rows={3} value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder={"gaming phones\nair fryer"} />
            </Field>
          </fieldset>

          <div className="max-w-md">
            <Publish
              id="ap-new"
              label="After adding a product"
              value={form.publishNew}
              onChange={(publishNew) => set({ publishNew })}
              publish="Check it and publish it when it passes"
              keep="Leave it as a draft"
              hint={form.fixDrafts && form.publishDrafts ? "“Fix drafts” below is set to publish, so it can publish these drafts later." : "You publish them yourself."}
            />
          </div>

          <div className="space-y-2 rounded-md border p-3 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">When a store blocks the server</p>
            <p>
              Amazon and Flipkart often refuse automatic visits.{" "}
              {canSearch && form.webSearch
                ? "Autopilot then finds products with your AI key's web search, using only real store links."
                : "The run then waits, and you paste one store page to let it go on. A Claude or OpenAI key with web search switched on below avoids this."}
            </p>
            <p>
              {apiReady
                ? "Your Amazon API supplies the details and pictures of Amazon products."
                : "Products found by web search often have no picture, and those stay drafts until you add one. Connecting the Amazon API later solves this for Amazon products."}
            </p>
          </div>
          {saveButton}
        </CardContent>
      </Card>

      <Card>
        {head(
          "fix",
          "fixDrafts",
          "Fix drafts",
          `Fills what a draft is missing, fixes its SEO and publishes it when it passes. Missing categories, links, names, pictures and details come from your site and the stores; pictures and details are never made up. To pass, a draft needs a picture, an affiliate link, a category, complete texts and an SEO score of ${BAD_SEO} or more, and AI must find that its texts match the product. Products you took offline or marked for review are left alone.`,
        )}
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-4">
            <When id="ap-fix" every={form.fixEveryHours} hour={form.fixHour} onChange={(fixEveryHours, fixHour) => set({ fixEveryHours, fixHour })} />
            <Field label="Drafts per run (up to 30)" htmlFor="ap-drafts">
              <Input id="ap-drafts" type="number" min={1} max={30} value={perCheck} onChange={(e) => setPerCheck(e.target.value)} />
            </Field>
            <Publish id="ap-mode" label="When a draft is fixed" value={form.publishDrafts} onChange={(publishDrafts) => set({ publishDrafts })} publish="Publish it when it passes" keep="Leave it for my review" hint="You publish them yourself." />
          </div>
          <div className="space-y-3 text-sm">
            <Choice
              checked={form.deleteDrafts}
              onChange={(deleteDrafts) => set({ deleteDrafts })}
              label="Delete drafts it could not fix"
              text="Only after its tries are used up and the days below have passed. Never drafts you keep, took offline, marked for review or used in a guide or comparison, and never because of a missing category or affiliate link. Deleting cannot be undone; the run lists what was deleted, with its store link."
            />
            {form.deleteDrafts ? (
              <div className="max-w-56 pl-6">
                <Field label="Days to wait" htmlFor="ap-days" hint="Counted from its last try or your last edit.">
                  <Input id="ap-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
                </Field>
              </div>
            ) : null}
            <Choice
              checked={form.repairSeo}
              onChange={(repairSeo) => set({ repairSeo })}
              label="Also fix live products that have bad SEO"
              text={`Only products with an SEO score below ${BAD_SEO}, up to ${MAX_REPAIRS} per run and at most ${MAX_SEO_TRIES} tries per product. Thin or missing texts are written by AI, and a missing category is set whatever the score. They change without asking you.`}
            />
          </div>
          {saveButton}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">For both</CardTitle>
          <CardDescription>AI cost this month, whole site: about ${status.spent.toFixed(2)}.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="max-w-md">
            <Field
              label="Stop when the site's AI cost this month reaches (US$)"
              htmlFor="ap-limit"
              hint={
                <>
                  An estimate from{" "}
                  <Link href="/admin/ai-usage" className="underline">
                    AI Usage
                  </Link>
                  . Models without a known price are not counted.
                </>
              }
            >
              <Input id="ap-limit" type="number" min={1} max={10000} value={limit} onChange={(e) => setLimit(e.target.value)} />
            </Field>
          </div>
          <div className="space-y-3 text-sm">
            {canSearch ? <Choice checked={form.webSearch} onChange={(webSearch) => set({ webSearch })} label="Search the web when a store blocks the server" text="Uses your AI key's paid web search, to find products and their specifications." /> : null}
            <Choice
              checked={form.telegram}
              onChange={(telegram) => set({ telegram })}
              label="Tell me on Telegram after each run"
              text={telegramLinked ? "Sent to the Telegram account linked to your admin account." : "Works after you link Telegram on the My Account page."}
            />
          </div>
          {saveButton}
        </CardContent>
      </Card>

      <Drafts drafts={status.drafts} on={form.fixDrafts} busy={busy} send={send} />

      {status.needsYou.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bad SEO that needs you</CardTitle>
            <CardDescription>
              Still below {BAD_SEO} after {MAX_SEO_TRIES} tries. Autopilot leaves these alone now. They disappear from this list once you improve them.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3 text-sm">
              {status.needsYou.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/products/${p.id}`} className="min-w-0 max-w-xl truncate text-primary hover:underline">
                    {p.title}
                  </Link>
                  <StatusBadge value={p.status} />
                  <ScoreBadge score={p.seoScore} />
                  <p className="w-full text-xs text-muted-foreground">{p.issues.join(" ")}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Latest runs</CardTitle>
          <CardDescription>Runs go on when you leave this page. A run missed while the site was asleep starts as soon as someone opens the site.</CardDescription>
        </CardHeader>
        <CardContent>
          {status.runs.length ? (
            <ul className="divide-y">
              {status.runs.map((r) => (
                <RunRow key={r.id} run={r} busy={busy} onPaste={(items) => send({ action: "paste", id: r.id, items })} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No runs yet. Press “Run once now” in either part to try it.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Drafts({ drafts, on, busy, send }: { drafts: AutopilotStatus["drafts"]; on: boolean; busy: boolean; send: (json: object) => Promise<boolean> }) {
  if (!(drafts.next.count + drafts.stay.count + drafts.held.count)) return null;
  const lists = [
    { ...drafts.next, title: "Will be checked", action: "Keep as draft", json: (id: string) => ({ action: "hold", id, hold: true }) },
    { ...drafts.stay, title: "Stay drafts for now", action: "Check again", json: (id: string) => ({ action: "recheck", id }) },
    { ...drafts.held, title: "Kept as drafts by you", action: "Let Autopilot check it", json: (id: string) => ({ action: "hold", id, hold: false }) },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Drafts</CardTitle>
        <CardDescription>
          {on ? "" : "“Fix drafts” is off, so nothing happens to these until you switch it on or run it once. "}
          Autopilot looks at most {MAX_CHECKS} times at a draft, then waits for you to press “Check again”.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {lists.map((l) =>
          l.count ? (
            <div key={l.title}>
              <p className="font-medium">
                {l.title} ({l.count})
              </p>
              <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto">
                {l.rows.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1 basis-56">
                      <Link href={`/admin/products/${d.id}`} className="block truncate text-primary hover:underline">
                        {d.title}
                      </Link>
                      {d.reason ? <p className="text-xs break-words text-muted-foreground">{d.reason}</p> : null}
                      {d.deleteAt ? <p className="text-xs text-red-600 dark:text-red-400">Will be deleted by the first run after {day(d.deleteAt)}.</p> : null}
                    </div>
                    <ScoreBadge score={d.seoScore} />
                    {d.deleteAt ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => send({ action: "hold", id: d.id, hold: true })} disabled={busy}>
                        Keep as draft
                      </Button>
                    ) : null}
                    {l.action !== "Check again" || d.recheck ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => send(l.json(d.id))} disabled={busy}>
                        {l.action}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
              {l.count > l.rows.length ? <p className="mt-2 text-xs text-muted-foreground">And {l.count - l.rows.length} more.</p> : null}
            </div>
          ) : null,
        )}
      </CardContent>
    </Card>
  );
}

function When({ id, every, hour, onChange }: { id: string; every: Form["everyHours"]; hour: number; onChange: (every: Form["everyHours"], hour: number) => void }) {
  return (
    <>
      <Field label="How often" htmlFor={`${id}-every`}>
        <select id={`${id}-every`} className={SELECT} value={every} onChange={(e) => onChange(Number(e.target.value) as Form["everyHours"], hour)}>
          {FREQUENCIES.map((f) => (
            <option key={f.hours} value={f.hours}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Time (India)" htmlFor={`${id}-hour`}>
        <select id={`${id}-hour`} className={SELECT} value={hour} onChange={(e) => onChange(every, Number(e.target.value))}>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

function Publish({ id, label, value, onChange, publish, keep, hint }: { id: string; label: string; value: boolean; onChange: (v: boolean) => void; publish: string; keep: string; hint: string }) {
  return (
    <Field label={label} htmlFor={id} hint={value ? undefined : hint}>
      <select id={id} className={SELECT} value={value ? "publish" : "draft"} onChange={(e) => onChange(e.target.value === "publish")}>
        <option value="publish">{publish}</option>
        <option value="draft">{keep}</option>
      </select>
    </Field>
  );
}

function Choice({ checked, onChange, label, text }: { checked: boolean; onChange: (v: boolean) => void; label: string; text: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{text}</span>
      </span>
    </label>
  );
}

function RunRow({ run, busy, onPaste }: { run: Run; busy: boolean; onPaste: (items: object[]) => void }) {
  const active = ACTIVE.includes(run.status);
  const live = run.products.filter((p) => p.product?.status === "PUBLISHED").length;
  const added = run.products.filter((p) => p.product).length;
  return (
    <li className="space-y-2 py-4 text-sm first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">
          {run.part === "new" ? "New products" : "Fix drafts"}, {when(run.at)}
        </span>
        <StatusBadge value={run.status === "PARTIAL" ? "NEEDS_YOU" : run.status} />
        {active ? (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> {run.step}
          </span>
        ) : run.products.length ? (
          <span className="text-muted-foreground">
            {added} added, {live} published
          </span>
        ) : null}
        {run.manual ? <span className="text-xs text-muted-foreground">Started by hand</span> : null}
      </div>
      {run.searches.length ? <p className="text-xs text-muted-foreground">Looked for: {run.searches.join(", ")}</p> : null}
      {run.error ? <p className="text-red-600">{run.error}</p> : null}
      {run.products.length ? (
        <ul className="space-y-1">
          {run.products.map((p) => (
            <li key={p.jobId} className="flex flex-wrap items-center gap-2">
              {p.product ? (
                <Link href={`/admin/products/${p.product.id}`} className="min-w-0 max-w-xl truncate text-primary hover:underline">
                  {p.title}
                </Link>
              ) : (
                <span className="min-w-0 max-w-xl truncate">{p.title}</span>
              )}
              <StatusBadge value={p.product && !ACTIVE.includes(p.status) && p.status !== "FAILED" ? p.product.status : p.status} />
              {p.product && !ACTIVE.includes(p.status) ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">SEO <ScoreBadge score={p.product.seoScore} /></span> : null}
              {p.error && p.status === "FAILED" ? <span className="text-xs text-red-600">{p.error}</span> : null}
              {p.seo ? (
                <p className="w-full text-xs break-words text-muted-foreground">
                  SEO done automatically. {p.seo.fixed.length ? `Fixed: ${p.seo.fixed.join("; ")}.` : "Nothing needed fixing after writing."}
                  {p.seo.problem ? <span className="block text-amber-700 dark:text-amber-300">Could not write the missing parts: {p.seo.problem}</span> : null}
                  {p.seo.open.length ? <span className="block text-amber-700 dark:text-amber-300">Needs you: {p.seo.open.join(" ")}</span> : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {run.deleted.length ? (
        <div>
          <p className="font-medium">Deleted drafts: {run.deleted.length}</p>
          <ul className="mt-1 space-y-1">
            {run.deleted.map((d) => (
              <li key={d.id}>
                {d.url?.startsWith("https://") ? (
                  <a href={d.url} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">
                    {d.title}
                  </a>
                ) : (
                  d.title
                )}
                <span className="block text-xs break-words text-muted-foreground">{d.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.checked.length ? (
        <div>
          <p className="font-medium">
            Drafts checked: {run.checked.filter((c) => c.published).length} of {run.checked.length} published
          </p>
          <ul className="mt-1 space-y-1">
            {run.checked.map((c) => (
              <li key={c.id}>
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/products/${c.id}`} className="min-w-0 max-w-xl truncate text-primary hover:underline">
                    {c.title}
                  </Link>
                  <StatusBadge value={c.published ? "PUBLISHED" : "DRAFT"} />
                </span>
                {c.reason ? <span className="block text-xs break-words text-amber-700 dark:text-amber-300">Stays a draft: {c.reason}</span> : null}
                {c.fixed.length ? <span className="block text-xs break-words text-muted-foreground">Fixed: {c.fixed.join("; ")}.</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.repairs.length ? (
        <div>
          <p className="font-medium">SEO of products already on the site</p>
          <ul className="mt-1 space-y-1">
            {run.repairs.map((r) => (
              <li key={r.id}>
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/products/${r.id}`} className="min-w-0 max-w-xl truncate text-primary hover:underline">
                    {r.title}
                  </Link>
                  <ScoreBadge score={r.before} /> <span className="text-xs text-muted-foreground">to</span> <ScoreBadge score={r.after} />
                </span>
                <span className="block text-xs break-words text-muted-foreground">{r.fixed.length ? `Fixed: ${r.fixed.join("; ")}.` : "Nothing could be fixed automatically."}</span>
                {r.problem ? <span className="block text-xs text-amber-700 dark:text-amber-300">Could not write the missing parts: {r.problem}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.notes.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-xs break-words text-muted-foreground">
          {run.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
      {run.blocked ? <PastePage blocked={run.blocked} busy={busy} onPaste={onPaste} /> : null}
    </li>
  );
}

function PastePage({ blocked, busy, onPaste }: { blocked: NonNullable<Run["blocked"]>; busy: boolean; onPaste: (items: object[]) => void }) {
  const { label, parseList } = STORES[blocked.store];
  const paste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    // A copied page arrives as HTML; copied page source (Ctrl+U) arrives as text.
    let items = parseList(e.clipboardData.getData("text/html"));
    if (!items.length) items = parseList(e.clipboardData.getData("text/plain"));
    if (items.length) onPaste(items.slice(0, 300));
    else toast.error(`No products found in what you pasted. Copy the whole ${label} page with Ctrl+A, then Ctrl+C.`);
  };
  return (
    <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <p className="flex gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" /> This run needs one page from you, because {label} refused the server.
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
      <Textarea aria-label={`Paste the ${label} page here`} rows={2} value="" onChange={() => undefined} onPaste={paste} disabled={busy} placeholder={`Paste the ${label} page here`} />
    </div>
  );
}
