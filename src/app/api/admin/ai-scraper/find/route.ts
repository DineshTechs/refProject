import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { FindLimitError, findProducts } from "@/lib/scraper/find-products";
import { listItemSchema, MAX_AUTO_PRODUCTS, storeQuerySchema } from "@/lib/scraper/query-schema";

const schema = z.object({
  search: storeQuerySchema,
  limit: z.number().int().min(1).max(MAX_AUTO_PRODUCTS),
  /** Products read in the browser from a copied store page, when the store blocks the server. */
  pasted: z.array(listItemSchema).max(300).optional(),
});

/** POST /api/admin/ai-scraper/find — products for a category, keyword or trend that are not on the site yet. */
export const POST = adminRoute(async (req, _ctx, admin) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const { search, limit, pasted } = parsed.data;
  try {
    return json(await findProducts(search, limit, admin.id, pasted));
  } catch (e) {
    if (e instanceof FindLimitError) return apiError(e.message, 429);
    throw e;
  }
}, "products");
