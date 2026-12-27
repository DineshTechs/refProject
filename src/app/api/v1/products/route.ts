import { apiError, json } from "@/lib/api";
import { apiRoute } from "@/lib/public-api/keys";
import { listProducts } from "@/lib/public-api/products";
import { listQuery } from "@/lib/public-api/schema";

export const dynamic = "force-dynamic";

/** GET /api/v1/products — products for another site, filtered and paged (see docs/PRODUCT-API.md). */
export const GET = apiRoute(async (req) => {
  const q = listQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) {
    const { path, message } = q.error.issues[0];
    return apiError(path.length ? `${path.join(".")}: ${message}` : message);
  }
  return json(await listProducts(q.data));
});
