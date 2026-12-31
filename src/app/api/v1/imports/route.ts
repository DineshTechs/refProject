import { after } from "next/server";
import { apiError, json, readJson } from "@/lib/api";
import { drainQueue } from "@/lib/jobs/queue";
import { importByKeyword } from "@/lib/public-api/imports";
import { apiRoute } from "@/lib/public-api/keys";
import { importBody } from "@/lib/public-api/schema";
import { rateLimit } from "@/lib/rate-limit";
import { FindLimitError } from "@/lib/scraper/find-products";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/imports — searches a store for a kind of product and imports
 * the best match (see docs/PRODUCT-API.md). Needs a key with the "import" scope.
 */
export const POST = apiRoute(async (req, _ctx, key) => {
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return apiError("The body is not valid JSON.");
  }
  const parsed = importBody.safeParse(body);
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 422);
  // Store searches come from this server's address: keep them few.
  const limit = await rateLimit(`api-import:${key.id}`, 20, 24 * 3600);
  if (!limit.ok) return apiError("This key has asked for 20 imports today. Try again tomorrow.", 429);
  try {
    const r = await importByKeyword(parsed.data, key);
    if ("error" in r) return apiError(`Could not search the store: ${r.error}`, r.blocked ? 503 : 502);
    if (r.results.some((x) => x.result === "queued")) after(() => drainQueue(1).catch(() => undefined));
    return json({ data: r.results }, 202);
  } catch (e) {
    if (e instanceof FindLimitError) return apiError(e.message, 429);
    throw e;
  }
}, "import");
