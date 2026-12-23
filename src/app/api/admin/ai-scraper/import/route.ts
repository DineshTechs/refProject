import { after } from "next/server";
import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { drainQueue, enqueueImport } from "@/lib/jobs/queue";
import { rateLimit } from "@/lib/rate-limit";
import { listItemSchema, MAX_AUTO_PRODUCTS } from "@/lib/scraper/query-schema";

const schema = z.object({
  items: z.array(listItemSchema).min(1).max(MAX_AUTO_PRODUCTS),
  mode: z.enum(["DRAFT", "PUBLISH"]),
  categoryId: z.string().max(60).optional(),
  research: z.boolean(),
});

/**
 * POST /api/admin/ai-scraper/import — queues the found products. The import
 * pipeline then collects details, writes the content and fixes the SEO.
 */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const limit = await rateLimit(`import-bulk:${admin.id}`, 10, 600);
  if (!limit.ok) return apiError("Too many bulk imports. Wait a few minutes and try again.", 429);
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { items, mode, categoryId, research } = parsed.data;
  if (categoryId && !(await db.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) return apiError("That category no longer exists.");

  const results = [];
  for (const i of items) {
    try {
      const { job, duplicateOf, existingProductId } = await enqueueImport({
        input: "url" in i ? i.url : i.asin,
        publishMode: mode,
        adminId: admin.id,
        manual: { title: i.title, images: i.image ? [i.image] : [], features: "features" in i ? i.features : undefined, categoryId, auto: { research } },
      });
      results.push({
        input: i.title,
        asin: i.asin,
        jobId: job.id,
        result: duplicateOf ? "already-importing" : existingProductId ? "refreshing" : "queued",
        productId: existingProductId,
      });
    } catch (e) {
      results.push({ input: i.title, asin: i.asin, result: "invalid", error: (e as Error).message });
    }
  }
  const queued = results.filter((r) => r.result === "queued" || r.result === "refreshing").length;
  await audit({ adminId: admin.id, action: "import.ai_scraper", entityType: "ImportJob", details: { items: items.length, queued, mode, research } });
  // The background worker does the rest; this just starts the first ones sooner.
  if (queued) after(() => drainQueue(2).catch(() => undefined));
  return json({ results }, 202);
}, "products");
