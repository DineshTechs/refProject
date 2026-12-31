import "server-only";
import type { ApiKey } from "@prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { enqueueImport } from "@/lib/jobs/queue";
import { findProducts, marketplaceOf } from "@/lib/scraper/find-products";
import type { StoreQuery } from "@/lib/scraper/stores";
import { getSettings } from "@/lib/settings";
import type { ImportBody } from "@/lib/public-api/schema";

export type ImportResult = {
  asin: string;
  title: string;
  /** queued: a new import job; existing: the product is already on the site; importing: an import of it is running. */
  result: "queued" | "existing" | "importing" | "invalid";
  jobId?: string;
  productId?: string;
  productSlug?: string;
  productStatus?: string;
  error?: string;
};

/**
 * Searches the store for the keyword and imports the best matches through the
 * normal import pipeline (details, content and SEO, then the Publishing
 * settings decide draft or published). Products already on the site are
 * returned as they are, so a caller can use them at once.
 */
export async function importByKeyword(body: ImportBody, key: ApiKey): Promise<{ results: ImportResult[] } | { error: string; blocked: boolean }> {
  const sort = body.store === "flipkart" && body.sort === "rated" ? "featured" : body.sort;
  const search = { store: body.store, query: { kind: "search", keyword: body.keyword, sort } } as StoreQuery;
  const found = await findProducts(search, body.limit, `api:${key.id}`, undefined, { keepExisting: true });
  if (found.error !== undefined) return { error: found.error, blocked: found.blocked };

  const marketplace = await marketplaceOf(body.store);
  const publishMode = (await getSettings("publishing")).defaultImportMode;
  const results: ImportResult[] = [];
  for (const i of found.items) {
    const existing = await db.product.findFirst({ where: { marketplace, asin: i.asin }, select: { id: true, slug: true, status: true } });
    if (existing) {
      results.push({ asin: i.asin, title: i.title, result: "existing", productId: existing.id, productSlug: existing.slug, productStatus: existing.status });
      continue;
    }
    try {
      const { job, duplicateOf } = await enqueueImport({
        input: ("url" in i && i.url) || i.asin,
        publishMode,
        adminId: null,
        manual: { title: i.title, images: i.image ? [i.image] : [], features: "features" in i ? i.features : undefined, auto: { research: true } },
      });
      results.push({ asin: i.asin, title: i.title, result: duplicateOf ? "importing" : "queued", jobId: duplicateOf ?? job.id });
    } catch (e) {
      results.push({ asin: i.asin, title: i.title, result: "invalid", error: (e as Error).message });
    }
  }
  await audit({
    action: "import.api",
    entityType: "ImportJob",
    details: { apiKey: key.name, apiKeyId: key.id, keyword: body.keyword, store: body.store, reason: body.reason, queued: results.filter((r) => r.result === "queued").length },
  });
  return { results };
}

/** An import job's progress, and the product once it exists. */
export async function importStatus(id: string) {
  const job = await db.importJob.findUnique({
    where: { id },
    select: { id: true, status: true, currentStage: true, error: true, warnings: true, createdAt: true, finishedAt: true, product: { select: { id: true, slug: true, status: true } } },
  });
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    stage: job.currentStage,
    error: job.error,
    warnings: job.warnings,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    product: job.product ? { id: job.product.id, slug: job.product.slug, status: job.product.status } : null,
  };
}
