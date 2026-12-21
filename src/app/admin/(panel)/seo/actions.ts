"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin, STAFF_ROLES } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { revalidatePublic, runProductSeo } from "@/lib/products/service";
import { planSeoFixes } from "@/lib/seo/autofix";
import { updateInternalLinks } from "@/lib/seo/related";
import { scoreGuide } from "@/lib/content/editorial";

export async function recalculateSeoScores(): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin(STAFF_ROLES);
  const [products, guides] = await Promise.all([
    db.product.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true } }),
    db.buyingGuide.findMany({ select: { id: true } }),
  ]);
  for (const p of products) await runProductSeo(p.id);
  for (const g of guides) await scoreGuide(g.id);
  await audit({ adminId: admin.id, action: "seo.recalculate", details: { products: products.length, guides: guides.length } });
  revalidatePath("/admin/seo");
  return { ok: true, message: `Recalculated ${products.length} product and ${guides.length} guide score(s).` };
}

/**
 * SEO Manager "Fix SEO for all products": applies the safe automatic fixes
 * (SEO title, meta and social descriptions, image alt text, overview H1s),
 * refreshes related-product links for published products and re-scores.
 * Slugs are left alone here (a URL change is done per product in the editor,
 * which adds the redirect). Content gaps are reported, not invented.
 */
export async function fixAllProductSeo(): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin(STAFF_ROLES);
  const products = await db.product.findMany({
    where: { status: { not: "ARCHIVED" } },
    include: {
      seo: true,
      images: { orderBy: { position: "asc" } },
      specifications: { where: { verified: true }, select: { name: true, value: true } },
      primaryCategory: { select: { name: true } },
    },
  });
  let fixedProducts = 0;
  let fixes = 0;
  let needWriting = 0;
  for (const p of products) {
    const { patch, changes, advice } = planSeoFixes({
      title: p.title,
      slug: p.slug,
      brand: p.brand,
      model: p.model,
      categoryName: p.primaryCategory?.name ?? null,
      shortDescription: p.shortDescription,
      overview: p.overview,
      specs: p.specifications,
      images: p.images.map((i) => ({ url: i.url, alt: i.alt ?? "" })),
      faqsCount: Array.isArray(p.faqs) ? p.faqs.length : 0,
      highlightsCount: p.highlights.length,
      prosCount: p.pros.length,
      consCount: p.cons.length,
      seo: {
        metaTitle: p.seo?.metaTitle ?? null,
        metaDescription: p.seo?.metaDescription ?? null,
        ogTitle: p.seo?.ogTitle ?? null,
        ogDescription: p.seo?.ogDescription ?? null,
      },
    });
    if (advice.some((a) => a.section)) needWriting++;
    const applied = changes.filter((c) => !c.startsWith("URL slug"));
    const seoData = Object.fromEntries(Object.entries(patch.seo).filter(([, v]) => v != null));
    if (Object.keys(seoData).length) {
      await db.productSeo.upsert({ where: { productId: p.id }, create: { productId: p.id, ...seoData }, update: seoData });
    }
    if (patch.images) {
      for (const [i, img] of p.images.entries()) {
        const alt = patch.images[i]?.alt;
        if (alt && alt !== img.alt) await db.productImage.update({ where: { id: img.id }, data: { alt } });
      }
    }
    if (patch.overview) await db.product.update({ where: { id: p.id }, data: { overview: patch.overview } });
    if (p.status === "PUBLISHED") await updateInternalLinks(p.id);
    await runProductSeo(p.id);
    if (applied.length) {
      fixedProducts++;
      fixes += applied.length;
      if (p.status === "PUBLISHED") revalidatePublic(p.slug);
    }
  }
  await audit({ adminId: admin.id, action: "seo.autofix", details: { products: products.length, fixedProducts, fixes } });
  revalidatePath("/admin/seo");
  return {
    ok: true,
    message:
      `Checked ${products.length} product(s): ${fixes} fix(es) applied to ${fixedProducts}.` +
      (needWriting ? ` ${needWriting} still need content written (thin overview, FAQs, pros/cons): open them and use "Fix SEO automatically" then "Write".` : ""),
  };
}

const path = z
  .string()
  .trim()
  .max(500)
  .refine((p) => p.startsWith("/") && !p.startsWith("//"), "Paths must start with a single /");

const redirectSchema = z.object({
  fromPath: path.refine((p) => !p.startsWith("/admin") && !p.startsWith("/api"), "Admin and API paths cannot be redirected"),
  toPath: z.union([path, z.string().trim().url().refine((u) => u.startsWith("https://"), "External targets must use https://")]),
  statusCode: z.coerce.number().refine((n) => [301, 302, 307, 308].includes(n)),
  note: z.string().trim().max(200).optional(),
});

export type RedirectState = { ok?: boolean; error?: string };

export async function saveRedirect(_prev: RedirectState, fd: FormData): Promise<RedirectState> {
  const admin = await requireAdmin(STAFF_ROLES);
  const parsed = redirectSchema.safeParse({
    fromPath: fd.get("fromPath"),
    toPath: fd.get("toPath"),
    statusCode: fd.get("statusCode") ?? 301,
    note: fd.get("note") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const from = d.fromPath.replace(/\/+$/, "") || "/";
  if (from === d.toPath) return { error: "A redirect cannot point to itself." };
  // Avoid simple loops (A→B while B→A exists).
  const loop = await db.redirect.findFirst({ where: { fromPath: d.toPath, toPath: from, isActive: true } });
  if (loop) return { error: `This would create a loop with the existing redirect ${d.toPath} → ${from}.` };
  await db.redirect.upsert({
    where: { fromPath: from },
    create: { fromPath: from, toPath: d.toPath, statusCode: d.statusCode, note: d.note ?? null },
    update: { toPath: d.toPath, statusCode: d.statusCode, note: d.note ?? null, isActive: true },
  });
  await audit({ adminId: admin.id, action: "redirect.save", entityType: "Redirect", details: { from, to: d.toPath } });
  revalidatePath("/admin/seo");
  return { ok: true };
}

export async function toggleRedirect(id: string, isActive: boolean) {
  const admin = await requireAdmin(STAFF_ROLES);
  await db.redirect.update({ where: { id }, data: { isActive } });
  await audit({ adminId: admin.id, action: "redirect.toggle", entityType: "Redirect", entityId: id, details: { isActive } });
  revalidatePath("/admin/seo");
}

export async function deleteRedirect(id: string) {
  const admin = await requireAdmin(STAFF_ROLES);
  await db.redirect.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "redirect.delete", entityType: "Redirect", entityId: id });
  revalidatePath("/admin/seo");
}
