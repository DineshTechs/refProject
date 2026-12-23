"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { slugify } from "@/lib/slug";
import { addStandardCategories } from "@/lib/categories/standard";

const optionalHttps = z.union([z.literal(""), z.string().trim().url().refine((u) => u.startsWith("https://"), "Use https://")]);

const categorySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().max(80).optional(),
  parentId: z.string().optional(),
  description: z.string().trim().max(5000).optional(),
  imageUrl: optionalHttps.optional(),
  imageAlt: z.string().trim().max(200).optional(),
  position: z.coerce.number().int().min(0).max(10000).default(0),
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),
  keywords: z.string().max(1000).optional(),
  relatedIds: z.array(z.string()).max(20).default([]),
  featuredProductIds: z.array(z.string()).max(50).default([]),
  metaTitle: z.string().trim().max(90).optional(),
  metaDescription: z.string().trim().max(200).optional(),
  noindex: z.boolean().default(false),
});

export type CategoryFormState = { error?: string; ok?: boolean };

function readForm(fd: FormData) {
  return {
    id: (fd.get("id") as string) || undefined,
    name: fd.get("name"),
    slug: (fd.get("slug") as string) || undefined,
    parentId: (fd.get("parentId") as string) || undefined,
    description: (fd.get("description") as string) || undefined,
    imageUrl: (fd.get("imageUrl") as string) ?? "",
    imageAlt: (fd.get("imageAlt") as string) || undefined,
    position: fd.get("position") ?? 0,
    isFeatured: fd.get("isFeatured") === "on",
    isActive: fd.get("isActive") === "on",
    keywords: (fd.get("keywords") as string) || undefined,
    relatedIds: fd.getAll("relatedIds").map(String),
    featuredProductIds: fd.getAll("featuredProductIds").map(String),
    metaTitle: (fd.get("metaTitle") as string) || undefined,
    metaDescription: (fd.get("metaDescription") as string) || undefined,
    noindex: fd.get("noindex") === "on",
  };
}

async function wouldCreateCycle(id: string, parentId: string): Promise<boolean> {
  let current: string | null = parentId;
  for (let i = 0; i < 50 && current; i++) {
    if (current === id) return true;
    const node: { parentId: string | null } | null = await db.category.findUnique({ where: { id: current }, select: { parentId: true } });
    current = node?.parentId ?? null;
  }
  return false;
}

export async function saveCategory(_prev: CategoryFormState, fd: FormData): Promise<CategoryFormState> {
  const admin = await requirePermission("categories");
  const parsed = categorySchema.safeParse(readForm(fd));
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { error: `${i.path.join(".")}: ${i.message}` };
  }
  const d = parsed.data;
  const slug = slugify(d.slug || d.name);
  if (!slug) return { error: "Slug is required (use Latin letters or numbers)." };
  const clash = await db.category.findFirst({ where: { slug, ...(d.id ? { id: { not: d.id } } : {}) } });
  if (clash) return { error: `The slug "${slug}" is already used by ${clash.name}.` };
  if (d.id && d.parentId && (await wouldCreateCycle(d.id, d.parentId))) {
    return { error: "A category cannot be placed inside itself or its own subcategory." };
  }

  const data = {
    name: d.name,
    slug,
    parentId: d.parentId || null,
    description: d.description || null,
    imageUrl: d.imageUrl || null,
    imageAlt: d.imageAlt || null,
    position: d.position,
    isFeatured: d.isFeatured,
    isActive: d.isActive,
    keywords: (d.keywords ?? "")
      .split(/[,\n]/)
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 50),
  };

  let id = d.id;
  const before = id ? await db.category.findUnique({ where: { id } }) : null;
  if (id) {
    await db.category.update({
      where: { id },
      data: { ...data, relatedTo: { set: d.relatedIds.filter((r) => r !== id).map((r) => ({ id: r })) } },
    });
  } else {
    const created = await db.category.create({
      data: { ...data, relatedTo: { connect: d.relatedIds.map((r) => ({ id: r })) } },
    });
    id = created.id;
  }

  // Featured products within this category
  await db.productCategory.updateMany({ where: { categoryId: id }, data: { isFeatured: false } });
  if (d.featuredProductIds.length) {
    await db.productCategory.updateMany({
      where: { categoryId: id, productId: { in: d.featuredProductIds } },
      data: { isFeatured: true },
    });
  }

  const seo = { metaTitle: d.metaTitle || null, metaDescription: d.metaDescription || null, noindex: d.noindex };
  await db.categorySeo.upsert({ where: { categoryId: id }, create: { categoryId: id, ...seo }, update: seo });

  if (before && before.slug !== slug) {
    const from = `/category/${before.slug}`;
    await db.redirect.upsert({
      where: { fromPath: from },
      create: { fromPath: from, toPath: `/category/${slug}`, note: "Auto: category slug changed" },
      update: { toPath: `/category/${slug}`, isActive: true },
    });
  }

  await audit({ adminId: admin.id, action: d.id ? "category.update" : "category.create", entityType: "Category", entityId: id });
  revalidatePath("/admin/categories");
  revalidatePath(`/category/${slug}`);
  if (!d.id) redirect(`/admin/categories/${id}`);
  return { ok: true };
}

export async function deleteCategory(id: string) {
  const admin = await requirePermission("categories");
  const cat = await db.category.findUnique({ where: { id }, include: { _count: { select: { children: true } } } });
  if (!cat) return;
  // Children move up to the deleted category's parent.
  await db.category.updateMany({ where: { parentId: id }, data: { parentId: cat.parentId } });
  await db.category.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "category.delete", entityType: "Category", entityId: id, details: { name: cat.name } });
  revalidatePath("/admin/categories");
  redirect("/admin/categories");
}

/** Categories page: adds the main Amazon.in / Flipkart departments the site lacks. */
export async function addStandardCategoriesAction(): Promise<{ ok: boolean; message: string }> {
  const admin = await requirePermission("categories");
  const { added, kept } = await addStandardCategories();
  await audit({ adminId: admin.id, action: "category.add_standard", details: { added: added.length } });
  revalidatePath("/admin/categories");
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: added.length
      ? `Added ${added.length} categories: ${added.join(", ")}. ${kept} you already had were kept. Empty ones stay hidden from Google until they have a published product.`
      : `Nothing to add: all ${kept} standard categories are already there.`,
  };
}
