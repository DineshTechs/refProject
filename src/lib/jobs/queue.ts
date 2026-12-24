import "server-only";
import os from "node:os";
import { db } from "@/lib/db";
import { AmazonUrlError, parseAmazonInput } from "@/lib/amazon/url";
import { FLIPKART_MARKETPLACE, inspectFlipkartUrl, isFlipkartHost } from "@/lib/flipkart/url";
import { inspectMyntraUrl, isMyntraHost, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { getSettings } from "@/lib/settings";
import { initialStages } from "@/lib/import/stages";
import { RetryableError } from "@/lib/import/errors";
import { notifyImportFinished } from "@/lib/telegram/notify";
import { runImportJob, type ManualDetails } from "@/lib/import/pipeline";
import type { ImportJob, Prisma, PublishMode } from "@prisma/client";

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const STALE_LOCK_MS = 10 * 60_000;

export class EnqueueError extends Error {}

/**
 * Creates an import job. Validation runs immediately so the admin gets
 * instant feedback (detected ASIN). A transaction that first writes a
 * per-product lock document prevents two active jobs for the same product:
 * concurrent attempts hit a MongoDB write conflict and are retried, then see
 * the job the other request created.
 */
export async function enqueueImport(params: {
  input: string;
  publishMode: PublishMode;
  adminId: string | null;
  manual?: ManualDetails;
}): Promise<{ job: ImportJob; duplicateOf?: string; existingProductId?: string }> {
  let asin: string | null;
  let marketplace: string;
  if (isFlipkartHost(params.input)) {
    // Flipkart link: imported with the Flipkart Affiliate API (see lib/flipkart/import).
    const fk = inspectFlipkartUrl(params.input);
    if (!fk.valid) throw new AmazonUrlError(fk.error ?? "Not a Flipkart product link.", "INVALID_INPUT");
    asin = fk.pid;
    marketplace = FLIPKART_MARKETPLACE;
  } else if (isMyntraHost(params.input)) {
    const m = inspectMyntraUrl(params.input);
    if (!m.valid) throw new AmazonUrlError(m.error ?? "Not a Myntra product link.", "INVALID_INPUT");
    asin = m.id;
    marketplace = MYNTRA_MARKETPLACE;
  } else {
    const parsed = parseAmazonInput(params.input); // throws AmazonUrlError with a friendly message
    const amazon = await getSettings("amazon");
    asin = parsed.kind === "short-url" ? null : parsed.asin;
    marketplace = parsed.kind === "product-url" ? parsed.marketplace.code : getMarketplace(amazon.marketplace).code;
  }
  const dedupeKey = asin ? `${marketplace}:${asin}` : `url:${params.input.trim()}`;

  const lockKey = `lock:import:${dedupeKey}`;
  const attempt = () => db.$transaction(async (tx) => {
    await tx.rateLimitBucket.upsert({
      where: { key: lockKey },
      create: { key: lockKey, count: 1, resetAt: new Date(Date.now() + 3600_000) },
      update: { count: { increment: 1 }, resetAt: new Date(Date.now() + 3600_000) },
    });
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
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (e) {
      // P2034: write conflict with a concurrent enqueue of the same product. Retry.
      if ((e as { code?: string }).code !== "P2034" || i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

/**
 * Atomically claims the next runnable job (or a specific one). The status
 * check inside updateMany makes the claim exclusive: only one worker can move
 * a job from QUEUED to RUNNING.
 */
export async function claimImportJob(id?: string): Promise<ImportJob | null> {
  for (let tries = 0; tries < 5; tries++) {
    const candidate = id
      ? { id }
      : await db.importJob.findFirst({
          where: { status: "QUEUED", runAfter: { lte: new Date() } },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
    if (!candidate) return null;
    const now = new Date();
    const { count } = await db.importJob.updateMany({
      where: { id: candidate.id, status: "QUEUED" },
      data: { status: "RUNNING", lockedAt: now, lockedBy: WORKER_ID, attempts: { increment: 1 } },
    });
    if (count === 1) {
      const job = await db.importJob.findUnique({ where: { id: candidate.id } });
      if (job && !job.startedAt) {
        return db.importJob.update({ where: { id: job.id }, data: { startedAt: now } });
      }
      return job;
    }
    if (id) return null; // someone else claimed it, or it is not queued
  }
  return null;
}

export async function processImportJob(job: ImportJob) {
  await runAndRecord(job);
  await notifyImportFinished(job.id);
}

async function runAndRecord(job: ImportJob) {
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
  const res = await db.importJob.updateMany({ where: { id, status: "QUEUED" }, data: { status: "CANCELLED", finishedAt: new Date() } });
  await notifyImportFinished(id);
  return res;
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
