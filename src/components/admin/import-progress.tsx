"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { useAdminFetch } from "@/components/admin/csrf";
import type { ImportItem } from "@/lib/import/types";

export type { ImportItem };

type JobStatus = {
  id: string;
  status: string;
  asin: string | null;
  error: string | null;
  currentStage: string | null;
  product: { id: string; title: string; status: string; completeness: string; seoScore: number | null } | null;
};

const ACTIVE = ["QUEUED", "RUNNING"];
const SKIP_LABEL: Record<string, string> = {
  exists: "Already on the site (skipped)",
  duplicate: "Repeated in this list (skipped)",
  invalid: "Not a valid product link or ASIN",
};

/**
 * Progress of a batch of queued imports: polls their status, retries failed ones
 * and keeps the last batch across page reloads (per `storageKey`).
 */
export function ImportProgress({
  items,
  setItems,
  storageKey,
}: {
  items: ImportItem[];
  setItems: (items: ImportItem[]) => void;
  storageKey: string;
}) {
  const adminFetch = useAdminFetch();
  const [jobs, setJobs] = useState<Record<string, JobStatus>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the last batch across page reloads so progress is not lost.
  // A batch started just before leaving the page is newer than the saved one.
  const given = useRef(items.length > 0);
  useEffect(() => {
    if (given.current) return;
    let saved: ImportItem[] | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as ImportItem[] | null;
    } catch {
      /* ignore */
    }
    if (!saved?.length) return;
    const t = setTimeout(() => setItems(saved), 0);
    return () => clearTimeout(t);
  }, [storageKey, setItems]);
  useEffect(() => {
    if (items.length) localStorage.setItem(storageKey, JSON.stringify(items));
  }, [items, storageKey]);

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

  const retryFailed = async () => {
    let ok = 0;
    const next: ImportItem[] = [];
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

  const statusOf = (i: ImportItem) => (i.jobId ? (jobs[i.jobId]?.status ?? "QUEUED") : null);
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

  if (!items.length) return null;
  return (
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
                localStorage.removeItem(storageKey);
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
              <TableHead>SEO score</TableHead>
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
                  <TableCell>
                    <ScoreBadge score={st && !ACTIVE.includes(st) ? job?.product?.seoScore : null} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
