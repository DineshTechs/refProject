"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin, STAFF_ROLES } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { slugify } from "@/lib/slug";

/** Top-level paths used by the app; CMS pages cannot take these slugs. */
const RESERVED = new Set(["admin", "api", "go", "product", "category", "categories", "guides", "compare", "search", "blog", "contact", "sitemaps", "unsubscribe", "sitemap.xml", "robots.txt", "favicon.ico"]);

const schema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(2).max(150),
  slug: z.string().trim().max(100).optional(),
  type: z.enum(["STANDARD", "LEGAL", "BLOG"]),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  excerpt: z.string().trim().max(400).optional(),
  content: z.string().max(200_000),
  coverImage: z.union([z.literal(""), z.string().trim().url().refine((u) => u.startsWith("https://"), "Use an https:// image URL")]).optional(),
  metaTitle: z.string().trim().max(90).optional(),
  metaDescription: z.string().trim().max(200).optional(),
  noindex: z.boolean(),
});

export type PageFormState = { error?: string; ok?: boolean };
const pathFor = (type: string, slug: string) => (type === "BLOG" ? `/blog/${slug}` : `/${slug}`);

export async function savePage(_prev: PageFormState, fd: FormData): Promise<PageFormState> {
  const admin = await requireAdmin(STAFF_ROLES);
  const parsed = schema.safeParse({
    id: (fd.get("id") as string) || undefined,
    title: fd.get("title"),
    slug: (fd.get("slug") as string) || undefined,
    type: fd.get("type"),
    status: fd.get("status"),
    excerpt: (fd.get("excerpt") as string) || undefined,
    content: fd.get("content") ?? "",
    coverImage: (fd.get("coverImage") as string) ?? "",
    metaTitle: (fd.get("metaTitle") as string) || undefined,
    metaDescription: (fd.get("metaDescription") as string) || undefined,
    noindex: fd.get("noindex") === "on",
  });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { error: `${i.path.join(".")}: ${i.message}` };
  }
  const d = parsed.data;
  const slug = slugify(d.slug || d.title);
  if (!slug) return { error: "Slug is required (Latin letters or numbers)." };
  if (d.type !== "BLOG" && RESERVED.has(slug)) return { error: `"${slug}" is used by the site itself. Choose another slug.` };
  if (d.status === "PUBLISHED" && d.content.trim().length < 50) return { error: "Add some content before publishing." };
  const clash = await db.page.findFirst({ where: { slug, ...(d.id ? { id: { not: d.id } } : {}) }, select: { id: true } });
  if (clash) return { error: `The slug "${slug}" is already used by another page.` };

  const before = d.id ? await db.page.findUnique({ where: { id: d.id }, select: { slug: true, type: true, publishedAt: true } }) : null;
  const data = {
    title: d.title,
    slug,
    type: d.type,
    status: d.status,
    excerpt: d.excerpt || null,
    content: d.content,
    coverImage: d.coverImage || null,
    publishedAt: d.status === "PUBLISHED" ? (before?.publishedAt ?? new Date()) : (before?.publishedAt ?? null),
  };
  const page = d.id ? await db.page.update({ where: { id: d.id }, data }) : await db.page.create({ data });
  const seo = { metaTitle: d.metaTitle || null, metaDescription: d.metaDescription || null, noindex: d.noindex };
  await db.pageSeo.upsert({ where: { pageId: page.id }, create: { pageId: page.id, ...seo }, update: seo });

  if (before) {
    const from = pathFor(before.type, before.slug);
    const to = pathFor(d.type, slug);
    if (from !== to) {
      await db.redirect.upsert({ where: { fromPath: from }, create: { fromPath: from, toPath: to, note: "Auto: page slug changed" }, update: { toPath: to, isActive: true } });
    }
  }
  await audit({ adminId: admin.id, action: d.id ? "page.update" : "page.create", entityType: "Page", entityId: page.id });
  revalidatePath("/admin/pages");
  revalidatePath(pathFor(d.type, slug));
  if (!d.id) redirect(`/admin/pages/${page.id}`);
  return { ok: true };
}

export async function deletePage(id: string) {
  const admin = await requireAdmin(STAFF_ROLES);
  const p = await db.page.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "page.delete", entityType: "Page", entityId: id, details: { title: p.title } });
  redirect("/admin/pages");
}
