import "server-only";
import { db } from "@/lib/db";
import { rawDate, rawNum } from "@/lib/mongo";

export type RateLimitResult = { ok: boolean; remaining: number; resetAt: Date };

/**
 * Fixed-window rate limiter stored in MongoDB, so it works across multiple
 * server instances without Redis. One atomic findAndModify (pipeline update)
 * per call: a new or expired window restarts at 1, otherwise the count grows.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  const expired = { $lt: [{ $ifNull: ["$resetAt", null] }, "$$NOW"] };
  const res = (await db.$runCommandRaw({
    findAndModify: "RateLimitBucket",
    query: { _id: key },
    update: [
      {
        $set: {
          count: { $cond: [expired, 1, { $add: ["$count", 1] }] },
          resetAt: { $cond: [expired, { $add: ["$$NOW", windowSeconds * 1000] }, "$resetAt"] },
        },
      },
    ],
    upsert: true,
    new: true,
  })) as { value?: { count?: unknown; resetAt?: unknown } };
  const count = rawNum(res.value?.count ?? 1);
  const resetAt = res.value?.resetAt ? rawDate(res.value.resetAt) : new Date(Date.now() + windowSeconds * 1000);
  return { ok: count <= limit, remaining: Math.max(0, limit - count), resetAt };
}

export async function cleanupRateLimits() {
  await db.rateLimitBucket.deleteMany({ where: { resetAt: { lt: new Date(Date.now() - 3600_000) } } });
}
