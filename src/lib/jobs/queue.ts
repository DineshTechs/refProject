import "server-only";
import os from "node:os";
import { db } from "@/lib/db";
import { parseAmazonInput } from "@/lib/amazon/url";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { getSettings } from "@/lib/settings";
import { initialStages } from "@/lib/import/stages";
import { RetryableError, runImportJob, type ManualDetails } from "@/lib/import/pipeline";
import type { ImportJob, Prisma, PublishMode } from "@/generated/prisma/client";

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const STALE_LOCK_MS = 10 * 60_000;

export class EnqueueError extends Error {}

/**
 * Creates an import job. Validation runs immediately so the admin gets
 * instant feedback (detected ASIN). A PostgreSQL advisory lock + check
 * prevents two active jobs for the same product.
 */
export async function enqueueImport(params: {
  input: string;
  publishMode: PublishMode;
  adminId: string | null;
  manual?: ManualDetails;
}): Promise<{ job: ImportJob; duplicateOf?: string; existingProductId?: string }> {
  const parsed = parseAmazonInput(params.input); // throws AmazonUrlError with a friendly message
  const amazon = await getSettings("amazon");
  const asin = parsed.kind === "short-url" ? null : parsed.asin;
  const marketplace = parsed.kind === "product-url" ? parsed.marketplace.code : getMarketplace(amazon.marketplace).code;
  const dedupeKey = asin ? `${marketplace}:${asin}` : `url:${params.input.trim()}`;

  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${dedupeKey}))`;
    const active = await tx.importJob.findFirst({
      where: { dedupeKey, status: { in: ["QUEUED", "RUNNING"] } },
      orderBy: { createdAt: "desc" },
    });
    if (active) return { job: active, duplicateOf: active.id };
    const existing = asin ? await tx.product.findUnique({ where: { asin_marketplace: { asin, marketplace } }, select: { id: true } }) : null;
    const job = await tx.importJob.create({
      data: {
        input: params.input.trim(),
        asin,
        marketplace,
        dedupeKey,
        publishMode: params.publishMode,
        stages: initialStages() as unknown as Prisma.InputJsonValue,
        manualData: (params.manual ?? undefined) as Prisma.InputJsonValue | undefined,
        createdById: params.adminId,
      },
    });
    return { job, existingProductId: existing?.id };
  });
}

/** Atomically claims the next runnable job (or a specific one). */
export async function claimImportJob(id?: string): Promise<ImportJob | null> {
  const rows = id
    ? await db.$queryRaw<ImportJob[]>`
        UPDATE "ImportJob" SET status = 'RUNNING', "lockedAt" = now(), "lockedBy" = ${WORKER_ID},
          attempts = attempts + 1, "startedAt" = COALESCE("startedAt", now()), "updatedAt" = now()
        WHERE id = (SELECT id FROM "ImportJob" WHERE id = ${id} AND status = 'QUEUED' FOR UPDATE SKIP LOCKED)
        RETURNING *`
    : await db.$queryRaw<ImportJob[]>`
        UPDATE "ImportJob" SET status = 'RUNNING', "lockedAt" = now(), "lockedBy" = ${WORKER_ID},
          attempts = attempts + 1, "startedAt" = COALESCE("startedAt", now()), "updatedAt" = now()
        WHERE id = (
          SELECT id FROM "ImportJob" WHERE status = 'QUEUED' AND "runAfter" <= now()
          ORDER BY "createdAt" ASC FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING *`;
  return rows[0] ?? null;
}

export async function processImportJob(job: ImportJob) {
  try {
    const res = await runImportJob(job);
    await db.importJob.update({
      where: { id: job.id },
      data: { status: res.status, productId: res.productId, finishedAt: new Date(), lockedAt: null, lockedBy: null, error: null },
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof RetryableError && job.attempts < job.maxAttempts) {
      await db.importJob.update({
        where: { id: job.id },
        data: {
          status: "QUEUED",
          error: `Attempt ${job.attempts} failed: ${message}`,
          runAfter: new Date(Date.now() + e.delaySeconds * 1000 * job.attempts),
          lockedAt: null,
          lockedBy: null,
        },
      });
      return;
    }
    console.error(`[import] job ${job.id} failed`, e);
    await db.importJob.update({
      where: { id: job.id },
      data: { status: "FAILED", error: message.slice(0, 2000), finishedAt: new Date(), lockedAt: null, lockedBy: null },
    });
  }
}

/** Processes a specific job right away (called after enqueue). */
export async function processImportJobById(id: string) {
  const job = await claimImportJob(id);
  if (job) await processImportJob(job);
}

/** Re-queues jobs whose worker died mid-run. */
export async function recoverStaleJobs() {
  const cutoff = new Date(Date.now() - STALE_LOCK_MS);
  await db.importJob.updateMany({
    where: { status: "RUNNING", lockedAt: { lt: cutoff } },
    data: { status: "QUEUED", lockedAt: null, lockedBy: null, error: "Recovered after worker interruption" },
  });
}

export async function retryImportJob(id: string) {
  const job = await db.importJob.findUnique({ where: { id } });
  if (!job || !["FAILED", "PARTIAL", "CANCELLED"].includes(job.status)) return null;
  const active = job.dedupeKey
    ? await db.importJob.findFirst({ where: { dedupeKey: job.dedupeKey, status: { in: ["QUEUED", "RUNNING"] } } })
    : null;
  if (active) return active;
  return db.importJob.update({
    where: { id },
    data: {
      status: "QUEUED",
      attempts: 0,
      error: null,
      runAfter: new Date(),
      finishedAt: null,
      stages: initialStages() as unknown as Prisma.InputJsonValue,
      warnings: [],
    },
  });
}

export async function cancelImportJob(id: string) {
  return db.importJob.updateMany({ where: { id, status: "QUEUED" }, data: { status: "CANCELLED", finishedAt: new Date() } });
}

/** Drains up to `max` queued jobs; used by the worker loop. */
export async function drainQueue(max = 5) {
  let n = 0;
  while (n < max) {
    const job = await claimImportJob();
    if (!job) break;
    await processImportJob(job);
    n++;
  }
  return n;
}
