import { after } from "next/server";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { cancelImportJob, processImportJobById, retryImportJob } from "@/lib/jobs/queue";
import { audit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/admin/import/:id — job progress for the import screen. */
export const GET = adminRoute<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const job = await db.importJob.findUnique({
    where: { id },
    include: { product: { select: { id: true, title: true, slug: true, status: true, completeness: true, missingFields: true, seoScore: true } } },
  });
  if (!job) return apiError("Not found", 404);
  return json({
    id: job.id,
    status: job.status,
    asin: job.asin,
    marketplace: job.marketplace,
    stages: job.stages,
    currentStage: job.currentStage,
    warnings: job.warnings,
    error: job.error,
    attempts: job.attempts,
    publishMode: job.publishMode,
    runAfter: job.runAfter,
    product: job.product,
  });
}, "products");

/** POST /api/admin/import/:id — { action: "retry" | "cancel" } */
export const POST = adminRoute<Ctx>(async (req, { params }, admin) => {
  const { id } = await params;
  const body = await readJson<{ action?: string }>(req);
  if (body.action === "retry") {
    const job = await retryImportJob(id);
    if (!job) return apiError("Only failed, partial or cancelled jobs can be retried.", 409);
    await audit({ adminId: admin.id, action: "import.retry", entityType: "ImportJob", entityId: id });
    after(() => processImportJobById(job.id));
    return json({ jobId: job.id });
  }
  if (body.action === "cancel") {
    const r = await cancelImportJob(id);
    if (!r.count) return apiError("Only queued jobs can be cancelled.", 409);
    return json({ ok: true });
  }
  return apiError("Unknown action");
}, "products");
