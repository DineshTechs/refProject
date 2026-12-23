import "server-only";
import { db } from "@/lib/db";
import { guidePath } from "@/lib/content/guide-path";
import { getSiteConfig } from "@/lib/public/data";

/**
 * Sitemaps only list published, indexable URLs (noindex pages are left out).
 * The index at /sitemap.xml points to typed child sitemaps under /sitemaps/.
 */

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const notNoindex = { OR: [{ seo: null }, { seo: { noindex: false } }] };

export type SitemapEntry = { loc: string; lastmod?: Date | null };

export function urlsetXml(entries: SitemapEntry[]) {
  const body = entries
    .map((e) => `<url><loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod.toISOString()}</lastmod>` : ""}</url>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
}

export function indexXml(entries: SitemapEntry[]) {
  const body = entries
    .map((e) => `<sitemap><loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `<lastmod>${e.lastmod.toISOString()}</lastmod>` : ""}</sitemap>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</sitemapindex>`;
}

export async function sitemapIndex() {
  const { baseUrl, seo } = await getSiteConfig();
  if (seo.noindexSite) return [];
  const per = seo.productsPerSitemap;
  const where = { status: "PUBLISHED" as const, ...notNoindex };
  const [productCount, lastProduct, lastCat, lastGuide, lastComp, lastPage] = await Promise.all([
    db.product.count({ where }),
    db.product.findFirst({ where, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    db.category.findFirst({ where: { isActive: true }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    db.buyingGuide.findFirst({ where, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    db.comparison.findFirst({ where, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    db.page.findFirst({ where, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
  ]);
  const out: SitemapEntry[] = [{ loc: `${baseUrl}/sitemaps/pages.xml`, lastmod: lastPage?.updatedAt }];
  if (lastCat) out.push({ loc: `${baseUrl}/sitemaps/categories.xml`, lastmod: lastCat.updatedAt });
  for (let i = 1; i <= Math.ceil(productCount / per); i++) out.push({ loc: `${baseUrl}/sitemaps/products-${i}.xml`, lastmod: lastProduct?.updatedAt });
  if (lastGuide) out.push({ loc: `${baseUrl}/sitemaps/guides.xml`, lastmod: lastGuide.updatedAt });
  if (lastComp) out.push({ loc: `${baseUrl}/sitemaps/comparisons.xml`, lastmod: lastComp.updatedAt });
  return out;
}

/** Returns the entries for a child sitemap file name, or null if the name is unknown. */
export async function sitemapEntries(file: string): Promise<SitemapEntry[] | null> {
  const { baseUrl, seo } = await getSiteConfig();
  if (seo.noindexSite) return [];
  const where = { status: "PUBLISHED" as const, ...notNoindex };

  if (file === "pages.xml") {
    const pages = await db.page.findMany({ where, select: { slug: true, type: true, updatedAt: true } });
    const [latestGuide, latestGift] = await Promise.all([
      db.buyingGuide.findFirst({ where: { ...where, kind: "BUYING" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
      db.buyingGuide.findFirst({ where: { ...where, kind: "GIFT" }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    ]);
    return [
      { loc: `${baseUrl}/` },
      { loc: `${baseUrl}/categories` },
      ...(latestGuide ? [{ loc: `${baseUrl}/guides`, lastmod: latestGuide.updatedAt }] : []),
      ...(latestGift ? [{ loc: `${baseUrl}/gifts`, lastmod: latestGift.updatedAt }] : []),
      { loc: `${baseUrl}/compare` },
      { loc: `${baseUrl}/contact` },
      ...(pages.some((p) => p.type === "BLOG") ? [{ loc: `${baseUrl}/blog` }] : []),
      ...pages.map((p) => ({ loc: `${baseUrl}${p.type === "BLOG" ? "/blog" : ""}/${p.slug}`, lastmod: p.updatedAt })),
    ];
  }
  if (file === "categories.xml") {
    const cats = await db.category.findMany({ where: { isActive: true, ...notNoindex }, select: { id: true, slug: true, updatedAt: true, parentId: true } });
    // Only categories (or their subcategories) that hold a published product: empty pages are noindex.
    const [primary, links] = await Promise.all([
      db.product.findMany({ where: { status: "PUBLISHED", primaryCategoryId: { not: null } }, select: { primaryCategoryId: true }, distinct: ["primaryCategoryId"] }),
      db.productCategory.findMany({ where: { product: { status: "PUBLISHED" } }, select: { categoryId: true }, distinct: ["categoryId"] }),
    ]);
    const full = new Set([...primary.map((p) => p.primaryCategoryId!), ...links.map((l) => l.categoryId)]);
    const parentOf = new Map(cats.map((c) => [c.id, c.parentId]));
    for (const id of [...full]) {
      for (let p = parentOf.get(id); p && !full.has(p); p = parentOf.get(p)) full.add(p);
    }
    return cats.filter((c) => full.has(c.id)).map((c) => ({ loc: `${baseUrl}/category/${c.slug}`, lastmod: c.updatedAt }));
  }
  if (file === "guides.xml") {
    const rows = await db.buyingGuide.findMany({ where, select: { slug: true, kind: true, updatedAt: true } });
    return rows.map((r) => ({ loc: `${baseUrl}${guidePath(r)}`, lastmod: r.updatedAt }));
  }
  if (file === "comparisons.xml") {
    const rows = await db.comparison.findMany({ where, select: { slug: true, updatedAt: true } });
    return rows.map((r) => ({ loc: `${baseUrl}/compare/${r.slug}`, lastmod: r.updatedAt }));
  }
  const m = file.match(/^products-(\d{1,5})\.xml$/);
  if (m) {
    const n = Number(m[1]);
    if (n < 1) return null;
    const per = seo.productsPerSitemap;
    const rows = await db.product.findMany({
      where,
      orderBy: { publishedAt: "asc" },
      skip: (n - 1) * per,
      take: per,
      select: { slug: true, updatedAt: true },
    });
    if (!rows.length && n > 1) return null;
    return rows.map((r) => ({ loc: `${baseUrl}/product/${r.slug}`, lastmod: r.updatedAt }));
  }
  return null;
}
