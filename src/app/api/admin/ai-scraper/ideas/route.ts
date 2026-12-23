import { AIError } from "@/lib/ai/client";
import { suggestTrendIdeas } from "@/lib/ai/trend-ideas";
import { adminRoute, apiError, json } from "@/lib/api";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";

/** POST /api/admin/ai-scraper/ideas — AI suggestions for what to search. */
export const POST = adminRoute(async (_req, _ctx, admin) => {
  const limit = await rateLimit(`trend-ideas:${admin.id}`, 5, 60);
  if (!limit.ok) return apiError("Wait a minute before asking for more ideas.", 429);
  const categories = await db.category.findMany({ where: { isActive: true }, select: { name: true }, take: 60 });
  try {
    return json({ ideas: await suggestTrendIdeas(categories.map((c) => c.name)) });
  } catch (e) {
    if (e instanceof AIError) return apiError(e.message, 502);
    throw e;
  }
}, "products");
