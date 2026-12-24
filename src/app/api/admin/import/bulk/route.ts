import { after } from "next/server";
import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AmazonUrlError, parseAmazonInput } from "@/lib/amazon/url";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { drainQueue, enqueueImport } from "@/lib/jobs/queue";
import { getSettings } from "@/lib/settings";
import { FLIPKART_MARKETPLACE, inspectFlipkartUrl, isFlipkartHost } from "@/lib/flipkart/url";
import { inspectMyntraUrl, isMyntraHost, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { rateLimit } from "@/lib/rate-limit";

const MAX_BULK = 100;

const postSchema = z.object({
  inputs: z.array(z.string().trim().max(2048)).min(1).max(MAX_BULK, `At most ${MAX_BULK} items at a time.`),
  mode: z.enum(["DEFAULT", "DRAFT", "PUBLISH"]).default("DEFAULT"),
  /** When false, products that already exist are refreshed instead of skipped. */
  skipExisting: z.boolean().default(true),
});

type ItemResult = {
  input: string;
  asin: string | null;
  result: "queued" | "refreshing" | "already-importing" | "exists" | "duplicate" | "invalid";
  jobId?: string;
  productId?: string;
  error?: string;
};

/**
 * POST /api/admin/import/bulk — queues many imports at once. Each item goes
 * through the same queue as a single import, so the worker fetches them one
 * after another within the Amazon API rate limit.
 */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const limit = await rateLimit(`import-bulk:${admin.id}`, 10, 600);
  if (!limit.ok) return apiError("Too many bulk imports. Wait a few minutes and try again.", 429);
  const parsed = postSchema.safeParse(await readJson(req, 400_000));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { inputs, mode, skipExisting } = parsed.data;
  const [publishing, amazon] = await Promise.all([getSettings("publishing"), getSettings("amazon")]);
  const publishMode = mode === "DEFAULT" ? publishing.defaultImportMode : mode;
  const defaultMarket = getMarketplace(amazon.marketplace).code;

  const seen = new Set<string>();
  const results: ItemResult[] = [];
  for (const input of inputs.filter(Boolean)) {
    let asin: string | null = null;
    let marketplace: string = defaultMarket;
    try {
      if (isFlipkartHost(input)) {
        const f = inspectFlipkartUrl(input);
        if (!f.valid) throw new AmazonUrlError(f.error ?? "Not a Flipkart product link.", "INVALID_INPUT");
        asin = f.pid;
        marketplace = FLIPKART_MARKETPLACE;
      } else if (isMyntraHost(input)) {
        const m = inspectMyntraUrl(input);
        if (!m.valid) throw new AmazonUrlError(m.error ?? "Not a Myntra product link.", "INVALID_INPUT");
        asin = m.id;
        marketplace = MYNTRA_MARKETPLACE;
      } else {
        const p = parseAmazonInput(input);
        if (p.kind !== "short-url") asin = p.asin;
        if (p.kind === "product-url") marketplace = p.marketplace.code;
      }
    } catch (e) {
      results.push({ input, asin: null, result: "invalid", error: e instanceof AmazonUrlError ? e.message : "Not an Amazon, Flipkart or Myntra link, or an ASIN" });
      continue;
    }
    const key = asin ? `${marketplace}:${asin}` : input.trim();
    if (seen.has(key)) {
      results.push({ input, asin, result: "duplicate" });
      continue;
    }
    seen.add(key);
    if (asin && skipExisting) {
      const existing = await db.product.findUnique({ where: { asin_marketplace: { asin, marketplace } }, select: { id: true } });
      if (existing) {
        results.push({ input, asin, result: "exists", productId: existing.id });
        continue;
      }
    }
    try {
      const { job, duplicateOf, existingProductId } = await enqueueImport({ input, publishMode, adminId: admin.id });
      results.push({
        input,
        asin: job.asin,
        jobId: job.id,
        result: duplicateOf ? "already-importing" : existingProductId ? "refreshing" : "queued",
        productId: existingProductId,
      });
    } catch (e) {
      results.push({ input, asin, result: "invalid", error: e instanceof AmazonUrlError ? e.message : (e as Error).message });
    }
  }

  const queued = results.filter((r) => r.result === "queued" || r.result === "refreshing").length;
  await audit({ adminId: admin.id, action: "import.bulk", entityType: "ImportJob", details: { items: results.length, queued, publishMode } });
  // The background worker picks up the queue every few seconds; this just starts the first ones sooner.
  if (queued) after(() => drainQueue(2).catch(() => undefined));
  return json({ results }, 202);
}, "products");

/** GET /api/admin/import/bulk?ids=a,b,c — status of many jobs for the progress table. */
export const GET = adminRoute(async (req) => {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_BULK);
  if (!ids.length) return json({ jobs: [] });
  const jobs = await db.importJob.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      asin: true,
      error: true,
      currentStage: true,
      product: { select: { id: true, title: true, status: true, completeness: true, seoScore: true } },
    },
  });
  return json({ jobs });
}, "products");
