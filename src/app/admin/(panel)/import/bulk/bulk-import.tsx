"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FileUp, Loader2, RotateCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/admin/status-badge";
import { useAdminFetch } from "@/components/admin/csrf";

const MAX = 100;
const STORAGE_KEY = "bulk-import:last";

type Item = {
  input: string;
  asin: string | null;
  result: "queued" | "refreshing" | "already-importing" | "exists" | "duplicate" | "invalid";
  jobId?: string;
  productId?: string;
  error?: string;
};
type JobStatus = {
  id: string;
  status: string;
  asin: string | null;
  error: string | null;
  currentStage: string | null;
  product: { id: string; title: string; status: string; completeness: string } | null;
};

const ACTIVE = ["QUEUED", "RUNNING"];
const SKIP_LABEL: Record<string, string> = {
  exists: "Already on the site (skipped)",
  duplicate: "Repeated in this list (skipped)",
  invalid: "Not a valid Amazon link or ASIN",
};

/** Pulls Amazon links, short links and ASINs out of pasted text or a CSV file. */
export function extractItems(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\r\n,;\t]+/)) {
    const v = raw.trim().replace(/^["']|["']$/g, "").trim();
    if (!v) continue;
    if (/amazon\.|amzn\.(to|in)\/|a\.co\//i.test(v) || /^[A-Z0-9]{10}$/i.test(v)) out.push(v);
  }
  return out;
}

export function BulkImport({ defaultMode }: { defaultMode: "DRAFT" | "PUBLISH" }) {
  const adminFetch = useAdminFetch();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"DEFAULT" | "DRAFT" | "PUBLISH">("DEFAULT");
  const [skipExisting, setSkipExisting] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [jobs, setJobs] = useState<Record<string, JobStatus>>({});
  const [starting, setStarting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const found = useMemo(() => extractItems(text), [text]);

  // Keep the last batch across page reloads so progress is not lost.
  useEffect(() => {
    let saved: Item[] | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Item[] | null;
    } catch {
      /* ignore */
    }
    if (!saved?.length) return;
    const t = setTimeout(() => setItems(saved), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (items.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  const jobIds = useMemo(() => items.flatMap((i) => (i.jobId ? [i.jobId] : [])), [items]);
  const running = jobIds.some((id) => !jobs[id] || ACTIVE.includes(jobs[id].status));

  const refresh = useCallback(async () => {
    if (!jobIds.length) return;
    try {
      const res = await adminFetch<{ jobs: JobStatus[] }>(`/api/admin/import/bulk?ids=${jobIds.join(",")}`);
      setJobs(Object.fromEntries(res.jobs.map((j) => [j.id, j])));
    } catch {
      /* try again on the next tick */
    }
  }, [adminFetch, jobIds]);

  // Poll every 3 s while any job is still queued or running.
  useEffect(() => {
    if (!jobIds.length) return;
    let stop = false;
    const loop = async () => {
      await refresh();
      if (!stop && running) timer.current = setTimeout(loop, 3000);
    };
    timer.current = setTimeout(loop, 0);
    return () => {
      stop = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [jobIds, running, refresh]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) {
      toast.error("That file is too large. Use a CSV or text file under 1 MB.");
      return;
    }
    const list = extractItems(await file.text());
    if (!list.length) {
      toast.error("No Amazon links or ASINs found in that file.");
      return;
    }
    setText((t) => [t.trim(), ...list].filter(Boolean).join("\n"));
    toast.success(`${list.length} items added from ${file.name}`);
    if (fileRef.current) fileRef.current.value = "";
  };

  const start = async () => {
    if (!found.length) {
      toast.error("Paste Amazon product links or ASINs, one per line.");
      return;
    }
    if (found.length > MAX) {
      toast.error(`You have ${found.length} items. Import at most ${MAX} at a time.`);
      return;
    }
    setStarting(true);
    try {
      const res = await adminFetch<{ results: Item[] }>("/api/admin/import/bulk", { method: "POST", json: { inputs: found, mode, skipExisting } });
      setJobs({});
      setItems(res.results);
      setText("");
      const q = res.results.filter((r) => r.jobId).length;
      toast.success(q ? `${q} products queued. They are imported one after another.` : "Nothing new to import.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const retryFailed = async () => {
    let ok = 0;
    const next: Item[] = [];
    for (const i of items) {
      if (!i.jobId || jobs[i.jobId]?.status !== "FAILED") {
        next.push(i);
        continue;
      }
      try {
        const r = await adminFetch<{ jobId: string }>(`/api/admin/import/${i.jobId}`, { method: "POST", json: { action: "retry" } });
        next.push({ ...i, jobId: r.jobId });
        ok++;
      } catch (e) {
        next.push(i);
        toast.error((e as Error).message);
      }
    }
    setJobs({});
    setItems(next);
    if (ok) toast.success(`${ok} imports restarted`);
  };

  const statusOf = (i: Item) => (i.jobId ? (jobs[i.jobId]?.status ?? "QUEUED") : null);
  const summary = useMemo(() => {
    const s = { total: items.length, waiting: 0, completed: 0, partial: 0, failed: 0, skipped: 0 };
    for (const i of items) {
      const st = i.jobId ? (jobs[i.jobId]?.status ?? "QUEUED") : null;
      if (!st) s.skipped++;
      else if (ACTIVE.includes(st)) s.waiting++;
      else if (st === "COMPLETED") s.completed++;
      else if (st === "PARTIAL") s.partial++;
      else s.failed++;
    }
    return s;
  }, [items, jobs]);

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Products to import</CardTitle>
          <CardDescription>
            One per line: product links, affiliate links, amzn.to short links or ASINs. A CSV can have them in any column. Up to {MAX} at a time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"https://www.amazon.in/dp/B0XXXXXXXX\nhttps://amzn.to/xxxxxxx\nB0YYYYYYYY"}
            className="font-mono text-sm"
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className={found.length > MAX ? "font-medium text-red-600" : "text-muted-foreground"}>
              {found.length} item{found.length === 1 ? "" : "s"} found{found.length > MAX ? ` (limit ${MAX})` : ""}
            </span>
            <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <FileUp /> Upload CSV or text file
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              When done
              <select className="h-9 rounded-lg border bg-background px-2 text-sm" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="DEFAULT">Use default ({defaultMode === "PUBLISH" ? "publish when complete" : "save as draft"})</option>
                <option value="DRAFT">Save as drafts</option>
                <option value="PUBLISH">Publish complete products</option>
              </select>
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={skipExisting} onCheckedChange={(v) => setSkipExisting(v === true)} />
              Skip products already on the site
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={start} disabled={starting || !found.length}>
              {starting ? <Loader2 className="animate-spin" /> : <Upload />} Start bulk import
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Products with missing data are always saved as drafts, never published automatically.</p>
        </CardContent>
      </Card>

      {items.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {running ? <Loader2 className="size-4 animate-spin" /> : null}
              {running ? "Importing…" : "Last bulk import"}
            </CardTitle>
            <CardDescription>
              {summary.total} items: {summary.completed} complete, {summary.partial} with missing data, {summary.failed} failed, {summary.waiting} waiting,{" "}
              {summary.skipped} skipped. You can leave this page; imports carry on in the background.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {summary.failed ? (
                <Button size="sm" variant="outline" onClick={retryFailed}>
                  <RotateCw /> Retry failed
                </Button>
              ) : null}
              {!running ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setItems([]);
                    setJobs({});
                    localStorage.removeItem(STORAGE_KEY);
                  }}
                >
                  Clear list
                </Button>
              ) : null}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Product</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((i, n) => {
                  const st = statusOf(i);
                  const job = i.jobId ? jobs[i.jobId] : undefined;
                  const productId = job?.product?.id ?? i.productId;
                  return (
                    <TableRow key={`${n}-${i.input}`}>
                      <TableCell className="max-w-[280px] truncate font-mono text-xs" title={i.input}>
                        {job?.asin ?? i.asin ?? i.input}
                      </TableCell>
                      <TableCell>
                        {st ? (
                          <div className="flex items-center gap-2">
                            <StatusBadge value={st} />
                            {st === "RUNNING" && job?.currentStage ? <span className="text-xs text-muted-foreground">{job.currentStage}</span> : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">{SKIP_LABEL[i.result] ?? i.result}</span>
                        )}
                        {i.result === "refreshing" ? <div className="text-xs text-muted-foreground">Existing product, refreshing its data</div> : null}
                        {job?.error && !ACTIVE.includes(job.status) ? <div className="text-xs text-red-600">{job.error}</div> : null}
                        {i.error ? <div className="text-xs text-red-600">{i.error}</div> : null}
                      </TableCell>
                      <TableCell className="text-sm">
                        {productId ? (
                          <Link href={`/admin/products/${productId}`} className="text-primary hover:underline">
                            {job?.product?.title ?? "Open product"}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
