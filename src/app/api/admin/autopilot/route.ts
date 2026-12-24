import { z } from "zod";
import { aiConfigured } from "@/lib/ai/client";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { hasPermission } from "@/lib/auth/permissions";
import { holdDraft, recheckDraft } from "@/lib/autopilot/drafts";
import { AutopilotError, autopilotStatus, continueWithPage, runNow, saveAutopilot, stopRun } from "@/lib/autopilot/run";
import { listItemSchema } from "@/lib/scraper/query-schema";
import { autopilotSettingsSchema, getSettings } from "@/lib/settings";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), settings: autopilotSettingsSchema.omit({ adminId: true, since: true, fixSince: true, deleteSince: true, hold: true }) }),
  z.object({ action: z.literal("run"), part: z.enum(["new", "fix"]) }),
  z.object({ action: z.literal("stop") }),
  /** Keep a draft back from Autopilot, or give it free again. */
  z.object({ action: z.literal("hold"), id: z.string().min(1).max(60), hold: z.boolean() }),
  /** Let Autopilot look at a draft again. */
  z.object({ action: z.literal("recheck"), id: z.string().min(1).max(60) }),
  /** Products read in the browser from a copied store page. */
  z.object({ action: z.literal("paste"), id: z.string().min(1).max(60), items: z.array(listItemSchema).min(1).max(300) }),
]);

/** GET /api/admin/autopilot — the next run and the latest ones. */
export const GET = adminRoute(async () => json(await autopilotStatus()), "products");

/** POST /api/admin/autopilot — save the settings, and start, stop or continue a run. */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const body = parsed.data;
  try {
    switch (body.action) {
      case "save": {
        const { settings } = body;
        if ((settings.enabled || settings.fixDrafts) && !(await aiConfigured())) return apiError("Add an AI key in AI Settings first.", 409);
        if (settings.enabled && !settings.keywords.length && !settings.trends && !settings.season && !settings.audience) return apiError("Choose at least one way to find products.");
        // What visitors do is analytics data.
        if (settings.audience && !hasPermission(admin, "analytics") && !(await getSettings("autopilot")).audience) return apiError("You need the Affiliate analytics permission to use audience interest.", 403);
        await saveAutopilot(settings, admin.id);
        break;
      }
      case "run":
        if (!(await aiConfigured())) return apiError("Add an AI key in AI Settings first.", 409);
        await runNow(body.part, admin.id);
        break;
      case "stop":
        await stopRun();
        break;
      case "hold":
        await holdDraft(body.id, body.hold);
        break;
      case "recheck":
        await recheckDraft(body.id);
        break;
      case "paste":
        await continueWithPage(body.id, body.items);
        break;
    }
    return json(await autopilotStatus());
  } catch (e) {
    if (e instanceof AutopilotError) return apiError(e.message, 409);
    throw e;
  }
}, "products");
