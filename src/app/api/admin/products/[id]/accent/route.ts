import { z } from "zod";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { revalidatePublic } from "@/lib/products/service";

type Ctx = { params: Promise<{ id: string }> };

const MAX_BYTES = 4_000_000;

/**
 * GET /api/admin/products/:id/accent — returns the product's primary image
 * through this site, so the admin browser can read its pixels (store CDNs
 * do not allow that cross-origin) and pick the page accent color.
 * Only an image URL already saved on this product is fetched.
 */
export const GET = adminRoute<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const img = await db.productImage.findFirst({
    where: { productId: id },
    orderBy: [{ isPrimary: "desc" }, { position: "asc" }],
    select: { url: true },
  });
  if (!img || !img.url.startsWith("https://")) return apiError("This product has no image.", 404);
  const res = await fetch(img.url, { signal: AbortSignal.timeout(10_000), redirect: "follow" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return apiError("The product image could not be loaded.", 502);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) return apiError("The product image is too large.", 413);
  return new Response(buf, { headers: { "content-type": type, "cache-control": "private, max-age=600" } });
}, "products");

const schema = z.object({ color: z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/)]) });

/** PUT /api/admin/products/:id/accent — saves only the accent color (used by the bulk picker). */
export const PUT = adminRoute<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError("Invalid color");
  const p = await db.product.update({
    where: { id },
    data: { accentColor: parsed.data.color ? parsed.data.color.toLowerCase() : null },
    select: { slug: true },
  });
  revalidatePublic(p.slug);
  return json({ ok: true });
}, "products");
