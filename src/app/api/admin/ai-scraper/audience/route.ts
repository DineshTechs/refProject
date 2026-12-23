import { ideasFromInterests } from "@/lib/ai/audience-ideas";
import { AIError, aiConfigured } from "@/lib/ai/client";
import { adminRoute, apiError, json } from "@/lib/api";
import { getAudienceInterests } from "@/lib/audience/interests";
import { plainIdeas } from "@/lib/audience/signals";
import { hasPermission } from "@/lib/auth/permissions";
import { rateLimit } from "@/lib/rate-limit";

/** POST /api/admin/ai-scraper/audience — product searches based on what this site's visitors looked at, clicked and searched for. */
export const POST = adminRoute(async (_req, _ctx, admin) => {
  // The evidence shown with each idea is analytics data.
  if (!hasPermission(admin, "analytics")) return apiError("You need the Affiliate analytics permission for this.", 403);
  const limit = await rateLimit(`audience-ideas:${admin.id}`, 5, 60);
  if (!limit.ok) return apiError("Wait a minute before asking again.", 429);
  const { enough, signals } = await getAudienceInterests();
  if (!enough) return apiError("There is not enough visitor activity to learn from yet.", 409);
  if (!(await aiConfigured())) return json({ ideas: plainIdeas(signals) });
  try {
    return json({ ideas: await ideasFromInterests(signals) });
  } catch (e) {
    if (e instanceof AIError) return apiError(e.message, 502);
    throw e;
  }
}, "products");
