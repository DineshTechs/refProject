"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ChevronDown, Circle, Loader2, MinusCircle, RotateCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/admin/form-fields";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { useAdminFetch } from "@/components/admin/csrf";
import { relativeTime } from "@/lib/format";
import type { StageState } from "@/lib/import/stages";

type JobView = {
  id: string;
  status: string;
  asin: string | null;
  marketplace: string | null;
  stages: StageState[];
  warnings: string[];
  error: string | null;
  attempts: number;
  publishMode: string;
  runAfter: string;
  product: { id: string; title: string; slug: string; status: string; completeness: string; missingFields: string[]; seoScore: number | null } | null;
};

const ASIN_RE = /(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|^)([A-Z0-9]{10})(?:[/?#]|$)/i;

function StageIcon({ status }: { status: StageState["status"] }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="size-4 text-emerald-600" />;
    case "running":
      return <Loader2 className="size-4 animate-spin text-primary" />;
    case "warning":
      return <AlertTriangle className="size-4 text-amber-600" />;
    case "failed":
      return <XCircle className="size-4 text-red-600" />;
    case "skipped":
      return <MinusCircle className="size-4 text-muted-foreground" />;
    default:
      return <Circle className="size-4 text-muted-foreground/50" />;
  }
}

export function ImportForm({
  categories,
  defaultMode,
  openManual,
  recent,
}: {
  categories: { id: string; name: string }[];
  defaultMode: "DRAFT" | "PUBLISH";
  openManual: boolean;
  recent: { id: string; input: string; asin: string | null; status: string; createdAt: string; product: { id: string; title: string } | null }[];
}) {
  const adminFetch = useAdminFetch();
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [job, setJob] = useState<JobView | null>(null);
  const [showManual, setShowManual] = useState(openManual);
  const [manual, setManual] = useState({ title: "", brand: "", description: "", features: "", categoryId: "", imageUrl: "", imageAlt: "" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const detected = (() => {
    const v = input.trim();
    if (!v) return null;
    if (/^(https?:\/\/)?(amzn\.to|amzn\.in|a\.co)\//i.test(v)) return "short link (resolved during import)";
    const m = v.match(ASIN_RE);
    return m ? m[1].toUpperCase() : null;
  })();

  const poll = useCallback(
    async (id: string) => {
      // Poll every 1.5 s until the job finishes. Unmount clears the pending timer, which stops the loop.
      for (;;) {
        try {
          const j = await adminFetch<JobView>(`/api/admin/import/${id}`);
          setJob(j);
          if (j.status === "QUEUED" || j.status === "RUNNING") {
            await new Promise<void>((resolve) => {
              timer.current = setTimeout(resolve, 1500);
            });
            continue;
          }
          if (j.status === "COMPLETED") toast.success("Import complete");
          else if (j.status === "PARTIAL") toast.warning("Imported with missing information. Review the product.");
          else if (j.status === "FAILED") toast.error(j.error ?? "Import failed");
        } catch (e) {
          toast.error((e as Error).message);
        }
        return;
      }
    },
    [adminFetch],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const submit = async (mode: "DEFAULT" | "DRAFT" | "PUBLISH") => {
    if (!input.trim()) {
      toast.error("Paste an Amazon, Flipkart or Myntra product link, or an ASIN.");
      return;
    }
    setSubmitting(mode);
    setJob(null);
    try {
      const hasManual = Object.values(manual).some((v) => v.trim());
      const res = await adminFetch<{ jobId: string; duplicateOf: string | null; existingProductId: string | null }>("/api/admin/import", {
        method: "POST",
        json: {
          input,
          mode,
          manual: hasManual
            ? { ...manual, features: manual.features.split("\n").map((s) => s.trim()).filter(Boolean), categoryId: manual.categoryId || undefined }
            : undefined,
        },
      });
      if (res.duplicateOf) toast.info("This product is already being imported. Showing its progress.");
      else if (res.existingProductId) toast.info("This product already exists. Its data will be refreshed, not duplicated.");
      await poll(res.jobId);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSubmitting(null);
    }
  };

  const action = async (act: "retry" | "cancel") => {
    if (!job) return;
    try {
      const r = await adminFetch<{ jobId?: string }>(`/api/admin/import/${job.id}`, { method: "POST", json: { action: act } });
      if (act === "retry" && r.jobId) poll(r.jobId);
      else poll(job.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const busy = !!submitting || job?.status === "RUNNING" || job?.status === "QUEUED";

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <label htmlFor="amazon-input" className="text-sm font-medium">
              Paste an Amazon, Flipkart or Myntra Product Link
            </label>
            <Input
              id="amazon-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !busy) submit("DEFAULT");
              }}
              placeholder="https://www.amazon.in/dp/B0XXXXXXXX?tag=yourtag-21  or  B0XXXXXXXX  or  https://www.flipkart.com/...?pid=XXXXXXXXXXXXXXXX  or  https://www.myntra.com/.../12345678/buy"
              className="h-14 text-base"
              autoFocus
            />
            <div className="text-sm text-muted-foreground">
              Detected ASIN: {detected ? <code className="font-medium text-foreground">{detected}</code> : <span>—</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="lg" onClick={() => submit("DEFAULT")} disabled={busy}>
                {submitting === "DEFAULT" ? <Loader2 className="animate-spin" /> : null} Import Product
              </Button>
              <Button size="lg" variant="outline" onClick={() => submit("DRAFT")} disabled={busy}>
                {submitting === "DRAFT" ? <Loader2 className="animate-spin" /> : null} Save as Draft
              </Button>
              <Button size="lg" variant="secondary" onClick={() => submit("PUBLISH")} disabled={busy}>
                {submitting === "PUBLISH" ? <Loader2 className="animate-spin" /> : null} Import and Publish
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              &ldquo;Import Product&rdquo; uses your default ({defaultMode === "PUBLISH" ? "publish when complete" : "save as draft"}). Products with missing data are never auto-published.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="cursor-pointer" onClick={() => setShowManual((v) => !v)}>
            <CardTitle className="flex items-center justify-between text-base">
              Manual details (optional)
              <ChevronDown className={`size-4 transition-transform ${showManual ? "rotate-180" : ""}`} />
            </CardTitle>
            <CardDescription>Used when Amazon API data is unavailable. Enter only facts you have verified.</CardDescription>
          </CardHeader>
          {showManual ? (
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field label="Product title" className="md:col-span-2">
                <Input value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} />
              </Field>
              <Field label="Brand">
                <Input value={manual.brand} onChange={(e) => setManual({ ...manual, brand: e.target.value })} />
              </Field>
              <Field label="Category">
                <select
                  className="h-9 w-full rounded-lg border bg-background px-2 text-sm"
                  value={manual.categoryId}
                  onChange={(e) => setManual({ ...manual, categoryId: e.target.value })}
                >
                  <option value="">Suggest automatically</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Short description" className="md:col-span-2">
                <Textarea rows={2} value={manual.description} onChange={(e) => setManual({ ...manual, description: e.target.value })} />
              </Field>
              <Field label="Verified key features (one per line)" className="md:col-span-2">
                <Textarea rows={4} value={manual.features} onChange={(e) => setManual({ ...manual, features: e.target.value })} />
              </Field>
              <Field label="Image URL (https, from a source you may use)">
                <Input value={manual.imageUrl} onChange={(e) => setManual({ ...manual, imageUrl: e.target.value })} />
              </Field>
              <Field label="Image alt text">
                <Input value={manual.imageAlt} onChange={(e) => setManual({ ...manual, imageAlt: e.target.value })} />
              </Field>
            </CardContent>
          ) : null}
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              Import progress {job ? <StatusBadge value={job.status} /> : null}
            </CardTitle>
            {job ? (
              <CardDescription>
                ASIN {job.asin ?? "—"} · {job.publishMode === "PUBLISH" ? "publish when complete" : "save as draft"}
                {job.attempts > 1 ? ` · attempt ${job.attempts}` : ""}
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>
            {!job ? (
              <p className="text-sm text-muted-foreground">Progress appears here after you start an import.</p>
            ) : (
              <div className="space-y-3">
                <ol className="space-y-2">
                  {job.stages.map((s) => (
                    <li key={s.key} className="flex gap-2 text-sm">
                      <StageIcon status={s.status} />
                      <div className="min-w-0 flex-1">
                        <div className={s.status === "pending" ? "text-muted-foreground" : ""}>{s.label}</div>
                        {s.message ? <div className="text-xs text-muted-foreground">{s.message}</div> : null}
                      </div>
                    </li>
                  ))}
                </ol>
                {job.status === "QUEUED" && job.error ? (
                  <p className="text-xs text-amber-700">
                    {job.error} Retrying {relativeTime(job.runAfter).replace(" ago", "") === "just now" ? "shortly" : "soon"}.
                  </p>
                ) : null}
                {job.status === "FAILED" ? <p className="text-sm text-red-600">{job.error}</p> : null}
                {job.product ? (
                  <div className="rounded-md border p-3 text-sm">
                    <div className="font-medium">{job.product.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <StatusBadge value={job.product.status} />
                      <StatusBadge value={job.product.completeness} />
                      <span className="text-xs">SEO</span> <ScoreBadge score={job.product.seoScore} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" asChild>
                        <Link href={`/admin/products/${job.product.id}`}>Review & edit</Link>
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/admin/products/${job.product.id}/preview`} target="_blank">
                          Preview
                        </Link>
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="flex gap-2">
                  {["FAILED", "PARTIAL", "CANCELLED"].includes(job.status) ? (
                    <Button size="sm" variant="outline" onClick={() => action("retry")}>
                      <RotateCw /> Retry
                    </Button>
                  ) : null}
                  {job.status === "QUEUED" ? (
                    <Button size="sm" variant="ghost" onClick={() => action("cancel")}>
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent imports</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {recent.length === 0 ? <p className="text-muted-foreground">None yet.</p> : null}
            {recent.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <StatusBadge value={r.status} />
                <Link href={r.product ? `/admin/products/${r.product.id}` : `/admin/import-history/${r.id}`} className="flex-1 truncate hover:underline">
                  {r.product?.title ?? r.asin ?? r.input}
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(r.createdAt)}</span>
              </div>
            ))}
            <Link href="/admin/import-history" className="text-primary underline">
              All import history
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
