"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { normalizeTag, replaceProductTags } from "@/lib/affiliate/tag-owners";
import { audit } from "@/lib/audit";
import { productInput } from "@/lib/products/schema";
import { deleteProducts, ProductError, saveProduct, setProductStatus } from "@/lib/products/service";

export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; error: string };

const ids = z.array(z.string().min(1)).min(1).max(500);

const bulkSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish"), ids }),
  z.object({ action: z.literal("draft"), ids }),
  z.object({ action: z.literal("archive"), ids }),
  z.object({ action: z.literal("delete"), ids }),
  z.object({ action: z.literal("category"), ids, categoryId: z.string().min(1) }),
  z.object({ action: z.literal("flag"), ids, flag: z.enum(["isFeatured", "isTrending", "isRecommended"]), value: z.boolean() }),
]);

export async function bulkProductAction(input: z.infer<typeof bulkSchema>): Promise<ActionResult> {
  const admin = await requirePermission("products");
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const a = parsed.data;
  try {
    switch (a.action) {
      case "publish":
      case "draft":
      case "archive": {
        const status = a.action === "publish" ? "PUBLISHED" : a.action === "draft" ? "DRAFT" : "ARCHIVED";
        const results = await setProductStatus(a.ids, status, admin.id);
        const failed = results.filter((r) => !r.ok);
        revalidatePath("/admin/products");
        if (failed.length) {
          return {
            ok: false,
            error: `${results.length - failed.length} updated, ${failed.length} blocked: ${failed
              .slice(0, 3)
              .map((f) => f.reason)
              .join(" | ")}`,
          };
        }
        return { ok: true, message: `${results.length} product(s) updated.` };
      }
      case "delete": {
        if (!admin.permissions.includes("products.delete")) return { ok: false, error: "You do not have permission to delete products." };
        const n = await deleteProducts(a.ids, admin.id);
        revalidatePath("/admin/products");
        return { ok: true, message: `${n} product(s) deleted.` };
      }
      case "category": {
        const cat = await db.category.findUnique({ where: { id: a.categoryId } });
        if (!cat) return { ok: false, error: "Category not found." };
        // MongoDB has no skipDuplicates: only create links that do not exist yet.
        const existing = await db.productCategory.findMany({
          where: { categoryId: a.categoryId, productId: { in: a.ids } },
          select: { productId: true },
        });
        const have = new Set(existing.map((e) => e.productId));
        const missing = a.ids.filter((productId) => !have.has(productId));
        await db.$transaction([
          db.product.updateMany({ where: { id: { in: a.ids } }, data: { primaryCategoryId: a.categoryId } }),
          db.productCategory.createMany({ data: missing.map((productId) => ({ productId, categoryId: a.categoryId })) }),
        ]);
        await audit({ adminId: admin.id, action: "product.bulk_category", entityType: "Product", details: { ids: a.ids, categoryId: a.categoryId } });
        revalidatePath("/admin/products");
        return { ok: true, message: `Moved ${a.ids.length} product(s) to ${cat.name}.` };
      }
      case "flag": {
        await db.product.updateMany({ where: { id: { in: a.ids } }, data: { [a.flag]: a.value } });
        await audit({ adminId: admin.id, action: "product.bulk_flag", entityType: "Product", details: { ids: a.ids, flag: a.flag, value: a.value } });
        revalidatePath("/admin/products");
        return { ok: true, message: "Updated." };
      }
    }
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** Admins only: sets one tracking tag on every affiliate link of the selected products. */
export async function replaceAffiliateTagAction(input: { ids: string[]; tag: string }): Promise<ActionResult> {
  const admin = await requirePermission("products.links");
  const parsedIds = ids.safeParse(input.ids);
  if (!parsedIds.success) return { ok: false, error: "Select at least one product." };
  const tag = normalizeTag(input.tag ?? "");
  if (!tag) return { ok: false, error: "Enter a valid tracking ID, for example yourname-21." };
  const res = await replaceProductTags(parsedIds.data, tag);
  await audit({ adminId: admin.id, action: "product.replaceTag", entityType: "Product", details: { tag, products: parsedIds.data.length, previous: res.previous } });
  revalidatePath("/admin/products");
  return { ok: true, message: `Tracking ID ${tag} set on ${res.links} link(s) of ${parsedIds.data.length} product(s).` };
}

export async function saveProductAction(productId: string, raw: unknown): Promise<ActionResult<{ slug: string }>> {
  const admin = await requirePermission("products");
  const parsed = productInput.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: `${first.path.join(".") || "Form"}: ${first.message}` };
  }
  try {
    // People without the affiliate-links permission cannot see or change links; existing links are kept as they are.
    const res = await saveProduct(productId, parsed.data, admin.id, { keepLinks: !admin.permissions.includes("products.links") });
    const after = await db.product.findUnique({ where: { id: productId }, select: { status: true, missingFields: true } });
    await audit({ adminId: admin.id, action: "product.update", entityType: "Product", entityId: productId });
    revalidatePath(`/admin/products/${productId}`);
    if (parsed.data.status === "PUBLISHED" && after?.status !== "PUBLISHED") {
      const { publishBlockers } = await import("@/lib/products/service");
      const blockers = await publishBlockers(productId);
      return { ok: false, error: `Saved, but not published: ${blockers.join(" ")}` };
    }
    return { ok: true, message: "Product saved.", data: res };
  } catch (e) {
    if (e instanceof ProductError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Could not save the product." };
  }
}
