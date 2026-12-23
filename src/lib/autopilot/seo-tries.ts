import "server-only";
import type { Prisma } from "@prisma/client";
import type { Tries } from "@/lib/autopilot/repair";
import { db } from "@/lib/db";
import { refreshCompleteness } from "@/lib/products/service";
import { completeProductSeo } from "@/lib/seo/complete";

/** One row per SEO try of a product, so the tries can be counted. `output` keeps the texts from before it. */
export const SEO_JOB = "autopilot_seo";
/** One row per AI check of a draft. */
export const CHECK_JOB = "autopilot_check";
/** One row per try to fill what a product lacks. */
export const FILL_JOB = "autopilot_fill";

/** How often something was tried per product. Tries a person reset are CANCELLED and do not count. */
export async function countTries(kind: string): Promise<Tries> {
  const rows = await db.aIContentJob.groupBy({ by: ["productId"], where: { kind, status: { not: "CANCELLED" } }, _count: { _all: true }, _max: { createdAt: true } });
  return new Map(rows.flatMap((r) => (r.productId && r._max.createdAt ? [[r.productId, { count: r._count._all, last: r._max.createdAt }] as const] : [])));
}

/** One counted try. It is recorded before the work starts, so a crash can never lead to endless tries. */
export async function trySeo(id: string, mayWrite: () => Promise<void>) {
  const { title, ...before } = await db.product.findUniqueOrThrow({
    where: { id },
    select: { title: true, seoScore: true, shortDescription: true, overview: true, highlights: true, pros: true, cons: true, faqs: true, seo: { select: { metaTitle: true, metaDescription: true, ogTitle: true, ogDescription: true } } },
  });
  const row = await db.aIContentJob.create({ data: { kind: SEO_JOB, status: "RUNNING", productId: id, output: { title, before } as unknown as Prisma.InputJsonValue } });
  const r = await completeProductSeo(id, mayWrite).catch((e: Error) => ({ fixed: [], problem: e.message }));
  await refreshCompleteness(id);
  await db.aIContentJob.updateMany({ where: { id: row.id }, data: { status: r.problem ? "FAILED" : "COMPLETED", error: r.problem, finishedAt: new Date() } });
  return r;
}
