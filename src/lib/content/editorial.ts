import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { slugify, uniqueSlug } from "@/lib/slug";
import { faqSchema } from "@/lib/products/schema";
import { revalidatePublic } from "@/lib/products/service";
import type { Prisma } from "@prisma/client";
import { guidePath } from "@/lib/content/guide-path";

export class EditorialError extends Error {}

const seoInput = z.object({
  metaTitle: z.string().trim().max(90).default(""),
  metaDescription: z.string().trim().max(200).default(""),
  noindex: z.boolean().default(false),
});

const httpsOrEmpty = z.union([z.literal(""), z.string().trim().url().refine((u) => u.startsWith("https://"), "Use an https:// URL")]);

export const guideInput = z.object({
  title: z.string().trim().min(5).max(150),
  slug: z.string().trim().max(100).default(""),
  kind: z.enum(["BUYING", "GIFT"]).default("BUYING"),
  giftType: z.enum(["RECIPIENT", "OCCASION", "INTEREST"]).nullable().default(null),
  language: z.enum(["en", "hi"]).default("en"),
  categoryId: z.string().nullable().default(null),
  heroImage: httpsOrEmpty.default(""),
  intro: z.string().max(20000).default(""),
  howToChoose: z.string().max(60000).default(""),
  body: z.string().max(100000).default(""),
  faqs: z.array(faqSchema).max(20).default([]),
  items: z
    .array(z.object({ productId: z.string().min(1), label: z.string().trim().max(60).default(""), summary: z.string().trim().max(1000).default("") }))
    .max(30)
    .default([]),
  seo: seoInput.default({ metaTitle: "", metaDescription: "", noindex: false }),
});
export type GuideInput = z.infer<typeof guideInput>;

export const comparisonInput = z.object({
  title: z.string().trim().min(5).max(150),
  slug: z.string().trim().max(120).default(""),
  summary: z.string().max(20000).default(""),
  verdict: z.string().max(20000).default(""),
  productIds: z.array(z.string().min(1)).min(2, "Pick at least 2 products").max(4, "Compare up to 4 products"),
  seo: seoInput.default({ metaTitle: "", metaDescription: "", noindex: false }),
});
export type ComparisonInput = z.infer<typeof comparisonInput>;

async function slugRedirect(prefix: string, before: string | undefined, after: string, note: string) {
  if (!before || before === after) return;
  const from = `${prefix}/${before}`;
  await db.redirect.upsert({
    where: { fromPath: from },
    create: { fromPath: from, toPath: `${prefix}/${after}`, note },
    update: { toPath: `${prefix}/${after}`, isActive: true },
  });
}

// ---------------------------------------------------------------- guides

export async function saveGuide(id: string | null, raw: unknown) {
  const d = guideInput.parse(raw);
  const before = id ? await db.buyingGuide.findUnique({ where: { id }, select: { slug: true, kind: true } }) : null;
  if (id && !before) throw new EditorialError("Guide not found");
  if (d.kind === "GIFT" && !d.giftType) throw new EditorialError("Choose whether this gift page is by recipient, occasion or interest.");
  const base = slugify(d.slug || d.title);
  if (!base) throw new EditorialError("Slug is required (Latin letters or numbers).");
  const slug = d.slug
    ? base
    : await uniqueSlug(base, async (s) => !!(await db.buyingGuide.findFirst({ where: { slug: s, ...(id ? { id: { not: id } } : {}) } })));
  const clash = await db.buyingGuide.findFirst({ where: { slug, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) throw new EditorialError(`The slug "${slug}" is already used by another guide.`);

  const productIds = [...new Set(d.items.map((i) => i.productId))];
  const existing = await db.product.count({ where: { id: { in: productIds } } });
  if (existing !== productIds.length) throw new EditorialError("One or more selected products no longer exist.");

  const data = {
    title: d.title,
    slug,
    kind: d.kind,
    giftType: d.kind === "GIFT" ? d.giftType : null,
    language: d.language,
    categoryId: d.categoryId || null,
    heroImage: d.heroImage || null,
    intro: d.intro || null,
    howToChoose: d.howToChoose || null,
    body: d.body || null,
    faqs: d.faqs as unknown as Prisma.InputJsonValue,
  };
  const guide = await db.$transaction(async (tx) => {
    const g = id ? await tx.buyingGuide.update({ where: { id }, data }) : await tx.buyingGuide.create({ data });
    await tx.buyingGuideProduct.deleteMany({ where: { guideId: g.id } });
    const seen = new Set<string>();
    let position = 0;
    for (const it of d.items) {
      if (seen.has(it.productId)) continue;
      seen.add(it.productId);
      await tx.buyingGuideProduct.create({
        data: { guideId: g.id, productId: it.productId, position: position++, label: it.label || null, summary: it.summary || null },
      });
    }
    await tx.guideSeo.upsert({
      where: { guideId: g.id },
      create: { guideId: g.id, metaTitle: d.seo.metaTitle || null, metaDescription: d.seo.metaDescription || null, noindex: d.seo.noindex },
      update: { metaTitle: d.seo.metaTitle || null, metaDescription: d.seo.metaDescription || null, noindex: d.seo.noindex },
    });
    return g;
  });
  if (before && (before.slug !== slug || before.kind !== d.kind)) {
    const from = guidePath(before);
    const to = guidePath({ kind: d.kind, slug });
    await db.redirect.upsert({
      where: { fromPath: from },
      create: { fromPath: from, toPath: to, note: "Auto: guide URL changed" },
      update: { toPath: to, isActive: true },
    });
  }
  await scoreGuide(guide.id);
  revalidateEditorial(guidePath({ kind: d.kind, slug }));
  return guide;
}

export async function guideBlockers(id: string): Promise<string[]> {
  const g = await db.buyingGuide.findUniqueOrThrow({
    where: { id },
    include: { items: { include: { product: { select: { status: true } } } } },
  });
  const out: string[] = [];
  const published = g.items.filter((i) => i.product.status === "PUBLISHED").length;
  if (published < 2) out.push("At least 2 published products are needed.");
  if (!g.intro || g.intro.trim().length < 80) out.push("Introduction is missing or too short.");
  if (!g.howToChoose || g.howToChoose.trim().length < 200)
    out.push(g.kind === "GIFT" ? "'Gift tips' section is missing or too short." : "'How to choose' section is missing or too short.");
  return out;
}

/** Lightweight SEO score for guides (same 0-100 scale; guidance only). */
export async function scoreGuide(id: string) {
  const g = await db.buyingGuide.findUniqueOrThrow({ where: { id }, include: { seo: true, items: true } });
  const issues: { severity: "error" | "warning"; code: string; message: string }[] = [];
  let score = 0;
  const title = g.seo?.metaTitle || g.title;
  if (title.length >= 30 && title.length <= 65) score += 15;
  else issues.push({ severity: "warning", code: "title_length", message: "SEO title should be 30-65 characters." });
  const md = g.seo?.metaDescription ?? "";
  if (md.length >= 110 && md.length <= 160) score += 15;
  else issues.push({ severity: "warning", code: "meta_description", message: "Meta description should be 110-160 characters." });
  const words = [g.intro, g.howToChoose, g.body].join(" ").split(/\s+/).filter(Boolean).length;
  if (words >= 800) score += 25;
  else if (words >= 400) {
    score += 15;
    issues.push({ severity: "warning", code: "thin", message: `Content is fairly short (${words} words).` });
  } else issues.push({ severity: "error", code: "thin", message: `Content is thin (${words} words).` });
  if ((g.howToChoose ?? "").includes("## ")) score += 10;
  else issues.push({ severity: "warning", code: "headings", message: "Add subheadings to the 'How to choose' section." });
  if (g.items.length >= 3) score += 15;
  else if (g.items.length >= 2) score += 8;
  else issues.push({ severity: "error", code: "products", message: "Add at least 2 products." });
  const faqs = Array.isArray(g.faqs) ? g.faqs.length : 0;
  if (faqs >= 3) score += 10;
  else issues.push({ severity: "warning", code: "faqs", message: "Add at least 3 FAQs." });
  if (g.categoryId || g.kind === "GIFT") score += 10;
  else issues.push({ severity: "warning", code: "category", message: "Assign a category for breadcrumbs and internal links." });
  await db.buyingGuide.update({ where: { id }, data: { seoScore: score, seoIssues: issues } });
  return { score, issues };
}

export async function setGuideStatus(id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED") {
  if (status === "PUBLISHED") {
    const blockers = await guideBlockers(id);
    if (blockers.length) throw new EditorialError(`Cannot publish: ${blockers.join(" ")}`);
  }
  const g = await db.buyingGuide.findUniqueOrThrow({ where: { id }, select: { publishedAt: true } });
  const updated = await db.buyingGuide.update({
    where: { id },
    data: { status, publishedAt: status === "PUBLISHED" ? (g.publishedAt ?? new Date()) : g.publishedAt },
  });
  revalidateEditorial(guidePath(updated));
  return updated;
}

// ---------------------------------------------------------------- comparisons

export async function saveComparison(id: string | null, raw: unknown, opts: { isAuto?: boolean } = {}) {
  const d = comparisonInput.parse(raw);
  const before = id ? await db.comparison.findUnique({ where: { id }, select: { slug: true } }) : null;
  if (id && !before) throw new EditorialError("Comparison not found");
  const base = slugify(d.slug || d.title, 120);
  if (!base) throw new EditorialError("Slug is required (Latin letters or numbers).");
  const slug = d.slug
    ? base
    : await uniqueSlug(base, async (s) => !!(await db.comparison.findFirst({ where: { slug: s, ...(id ? { id: { not: id } } : {}) } })));
  const clash = await db.comparison.findFirst({ where: { slug, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (clash) throw new EditorialError(`The slug "${slug}" is already used by another comparison.`);
  const ids = [...new Set(d.productIds)];
  if ((await db.product.count({ where: { id: { in: ids } } })) !== ids.length) throw new EditorialError("One or more selected products no longer exist.");

  const data = { title: d.title, slug, summary: d.summary || null, verdict: d.verdict || null, ...(opts.isAuto !== undefined ? { isAuto: opts.isAuto } : {}) };
  const c = await db.$transaction(async (tx) => {
    const c = id ? await tx.comparison.update({ where: { id }, data }) : await tx.comparison.create({ data });
    await tx.comparisonProduct.deleteMany({ where: { comparisonId: c.id } });
    await tx.comparisonProduct.createMany({ data: ids.map((productId, position) => ({ comparisonId: c.id, productId, position })) });
    const seo = { metaTitle: d.seo.metaTitle || null, metaDescription: d.seo.metaDescription || null, noindex: d.seo.noindex };
    await tx.comparisonSeo.upsert({ where: { comparisonId: c.id }, create: { comparisonId: c.id, ...seo }, update: seo });
    return c;
  });
  await slugRedirect("/compare", before?.slug, slug, "Auto: comparison slug changed");
  revalidateEditorial(`/compare/${slug}`);
  return c;
}

export async function comparisonBlockers(id: string): Promise<string[]> {
  const c = await db.comparison.findUniqueOrThrow({ where: { id }, include: { items: { include: { product: { select: { status: true } } } } } });
  const out: string[] = [];
  if (c.items.filter((i) => i.product.status === "PUBLISHED").length < 2) out.push("At least 2 published products are needed.");
  if (!c.summary || c.summary.trim().length < 60) out.push("Summary is missing or too short.");
  return out;
}

export async function setComparisonStatus(id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED") {
  if (status === "PUBLISHED") {
    const blockers = await comparisonBlockers(id);
    if (blockers.length) throw new EditorialError(`Cannot publish: ${blockers.join(" ")}`);
  }
  const c = await db.comparison.findUniqueOrThrow({ where: { id }, select: { publishedAt: true } });
  const updated = await db.comparison.update({
    where: { id },
    data: { status, publishedAt: status === "PUBLISHED" ? (c.publishedAt ?? new Date()) : c.publishedAt },
  });
  revalidateEditorial(`/compare/${updated.slug}`);
  return updated;
}

function revalidateEditorial(path: string) {
  revalidatePublic();
  try {
    revalidatePath(path);
  } catch {
    // outside a request
  }
}
