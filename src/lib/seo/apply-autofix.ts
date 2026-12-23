import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { revalidatePublic, runProductSeo } from "@/lib/products/service";
import { planSeoFixes, type AutofixAdvice } from "@/lib/seo/autofix";
import { updateInternalLinks } from "@/lib/seo/related";

/**
 * Applies the safe automatic SEO fixes to one saved product (SEO title, meta and
 * social descriptions, image alt text, overview H1s), refreshes related links when
 * it is published, and re-scores it. The slug is left alone: changing a URL needs
 * a redirect, which the product editor adds.
 */
export async function applySeoFixes(productId: string): Promise<{ changes: string[]; advice: AutofixAdvice[]; published: boolean; slug: string }> {
  const p = await db.product.findUniqueOrThrow({
    where: { id: productId },
    include: {
      seo: true,
      images: { orderBy: { position: "asc" } },
      specifications: { where: { verified: true }, select: { name: true, value: true } },
      primaryCategory: { select: { name: true } },
    },
  });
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
  const seoData = Object.fromEntries(Object.entries(patch.seo).filter(([, v]) => v != null));
  if (Object.keys(seoData).length) {
    await db.productSeo.upsert({ where: { productId }, create: { productId, ...seoData }, update: seoData });
  }
  if (patch.images) {
    for (const [i, img] of p.images.entries()) {
      const alt = patch.images[i]?.alt;
      if (alt && alt !== img.alt) await db.productImage.update({ where: { id: img.id }, data: { alt } });
    }
  }
  if (patch.overview) await db.product.update({ where: { id: productId }, data: { overview: patch.overview } });
  const published = p.status === "PUBLISHED";
  if (published) await updateInternalLinks(productId);
  await runProductSeo(productId);
  return { changes: changes.filter((c) => !c.startsWith("URL slug")), advice, published, slug: p.slug };
}

/** applySeoFixes for every product that is not archived. */
export async function applySeoFixesToAll(adminId: string): Promise<{ message: string }> {
  const products = await db.product.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true } });
  let fixedProducts = 0;
  let fixes = 0;
  let needWriting = 0;
  for (const { id } of products) {
    const { changes, advice, published, slug } = await applySeoFixes(id);
    if (advice.some((a) => a.section)) needWriting++;
    if (changes.length) {
      fixedProducts++;
      fixes += changes.length;
      if (published) revalidatePublic(slug);
    }
  }
  await audit({ adminId, action: "seo.autofix", details: { products: products.length, fixedProducts, fixes } });
  return {
    message:
      `Checked ${products.length} product(s): ${fixes} fix(es) applied to ${fixedProducts}.` +
      (needWriting ? ` ${needWriting} still need content written (thin overview, FAQs, pros/cons): open them and use "Fix SEO automatically" then "Write".` : ""),
  };
}
