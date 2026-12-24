import { z } from "zod";
import { AIError } from "@/lib/ai/client";
import { suggestTrendIdeas } from "@/lib/ai/trend-ideas";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { STORE_KEYS } from "@/lib/scraper/stores";

const schema = z.object({ store: z.enum(STORE_KEYS).optional() });

/** POST /api/admin/ai-scraper/ideas — AI suggestions for what to search. */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const limit = await rateLimit(`trend-ideas:${admin.id}`, 5, 60);
  if (!limit.ok) return apiError("Wait a minute before asking for more ideas.", 429);
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { store } = parsed.data;
  const categories = await db.category.findMany({ where: { isActive: true }, select: { name: true }, take: 60 });
  try {
    return json({ ideas: await suggestTrendIdeas(categories.map((c) => c.name), store && [store]) });
  } catch (e) {
    if (e instanceof AIError) return apiError(e.message, 502);
    throw e;
  }
}, "products");
