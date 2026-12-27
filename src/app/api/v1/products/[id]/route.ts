import { audit } from "@/lib/audit";
import { apiError, json, readJson } from "@/lib/api";
import { ProductError } from "@/lib/products/service";
import { apiRoute } from "@/lib/public-api/keys";
import { getProduct, patchProduct } from "@/lib/public-api/products";
import { LINK_FIELDS, parseProductPatch } from "@/lib/public-api/schema";

export const dynamic = "force-dynamic";

type Ctx = RouteContext<"/api/v1/products/[id]">;

/** GET /api/v1/products/:id — one product by id or slug. */
export const GET = apiRoute<Ctx>(async (_req, ctx) => {
  const product = await getProduct((await ctx.params).id);
  return product ? json({ data: product }) : apiError("Product not found.", 404);
});

/** PATCH /api/v1/products/:id — changes only the fields that are sent. */
export const PATCH = apiRoute<Ctx>(async (req, ctx, key) => {
  let body: unknown;
  try {
    body = await readJson(req);
  } catch (e) {
    return e instanceof SyntaxError ? apiError("The body is not valid JSON.") : apiError("The body is too large (250 KB at most).", 413);
  }
  const parsed = parseProductPatch(body);
  if (!parsed.ok) return apiError(parsed.error, 422);
  if (!key.scopes.includes("links") && LINK_FIELDS.some((f) => parsed.fields.includes(f))) {
    return apiError(`This API key may not change store links (${LINK_FIELDS.join(", ")}). Leave them out.`, 403);
  }
  try {
    const res = await patchProduct((await ctx.params).id, parsed.patch);
    if (!res) return apiError("Product not found.", 404);
    await audit({ action: "product.api_update", entityType: "Product", entityId: res.product.id, details: { apiKey: key.name, apiKeyId: key.id, fields: parsed.fields } });
    return json({ data: res.product, warnings: res.warnings });
  } catch (e) {
    if (e instanceof ProductError) return apiError(e.message, 422);
    throw e;
  }
}, "edit");
