import { apiError, json } from "@/lib/api";
import { importStatus } from "@/lib/public-api/imports";
import { apiRoute } from "@/lib/public-api/keys";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/v1/imports/[id]">;

/** GET /api/v1/imports/:id — an import's progress, and the product once it exists. */
export const GET = apiRoute<Ctx>(async (_req, ctx) => {
  const id = (await ctx.params).id;
  if (!/^[a-z0-9]{20,40}$/i.test(id)) return apiError("Import not found.", 404);
  const job = await importStatus(id);
  return job ? json({ data: job }) : apiError("Import not found.", 404);
}, "import");
