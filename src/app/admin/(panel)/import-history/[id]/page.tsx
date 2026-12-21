import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import type { StageState } from "@/lib/import/stages";
import { JobActions } from "./job-actions";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Import job" };

export default async function ImportJobPage({ params }: PageProps<"/admin/import-history/[id]">) {
  const { id } = await params;
  const job = await db.importJob.findUnique({ where: { id }, include: { product: { select: { id: true, title: true } }, createdBy: { select: { name: true } } } });
  const admin = await requirePermissionPage("products");
  if (!job || (!admin.permissions.includes("imports.all") && job.createdById !== admin.id)) notFound();
  const stages = (job.stages as unknown as StageState[]) ?? [];
  return (
    <>
      <PageHeader title="Import job" description={job.input} actions={<JobActions id={job.id} status={job.status} />} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              Status <StatusBadge value={job.status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div>ASIN: {job.asin ?? "—"}</div>
            <div>Marketplace: {job.marketplace ?? "—"}</div>
            <div>Mode: {job.publishMode === "PUBLISH" ? "Import and publish" : "Save as draft"}</div>
            <div>Attempts: {job.attempts} / {job.maxAttempts}</div>
            <div>Created: {formatDateTime(job.createdAt)} {job.createdBy ? `by ${job.createdBy.name}` : ""}</div>
            <div>Finished: {formatDateTime(job.finishedAt)}</div>
            {job.product ? (
              <div>
                Product:{" "}
                <Link className="text-primary underline" href={`/admin/products/${job.product.id}`}>
                  {job.product.title}
                </Link>
              </div>
            ) : null}
            {job.error ? <p className="pt-2 text-red-600">{job.error}</p> : null}
            {job.warnings.length ? (
              <ul className="list-disc pt-2 pl-5 text-amber-700">
                {job.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Stages</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm">
              {stages.map((s) => (
                <li key={s.key} className="flex gap-3">
                  <span className="w-20 shrink-0">
                    <StatusBadge value={s.status.toUpperCase() === "DONE" ? "COMPLETED" : s.status.toUpperCase()} />
                  </span>
                  <div>
                    <div>{s.label}</div>
                    {s.message ? <div className="text-xs text-muted-foreground">{s.message}</div> : null}
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
