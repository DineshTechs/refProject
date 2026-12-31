import { db } from "@/lib/db";
import { getFilledCategoryIds, getSiteConfig } from "@/lib/public/data";
import { guidePath } from "@/lib/content/guide-path";
import { renderTokens } from "@/lib/public/pages";
import { buildLlmsTxt, type LlmsLink } from "@/lib/seo/llms";
import { TRUST_PAGE_SLUGS } from "@/lib/seo/entities";

export const dynamic = "force-dynamic";

const LIMIT = 200;
const indexable = { OR: [{ seo: null }, { seo: { noindex: false } }] };

/** GET /llms.txt — Markdown site guide for AI assistants, built from published content. */
export async function GET() {
  const { site, seo, compliance, baseUrl } = await getSiteConfig();
  if (seo.noindexSite) return new Response("Not found", { status: 404 });
  const published = { status: "PUBLISHED" as const, ...indexable };

  const [rawPages, allCategories, filled, guides, comparisons] = await Promise.all([
    db.page.findMany({ where: { ...published, type: { not: "BLOG" } }, select: { slug: true, title: true, excerpt: true, updatedAt: true }, orderBy: { title: "asc" } }),
    db.category.findMany({
      where: { isActive: true, parentId: null, ...indexable },
      select: { id: true, slug: true, name: true, description: true, seo: { select: { metaDescription: true } } },
      orderBy: { name: "asc" },
      take: LIMIT,
    }),
    getFilledCategoryIds(),
    db.buyingGuide.findMany({
      where: published,
      select: { slug: true, kind: true, title: true, intro: true, seo: { select: { metaDescription: true } } },
      orderBy: { updatedAt: "desc" },
      take: LIMIT,
    }),
    db.comparison.findMany({
      where: published,
      select: { slug: true, title: true, summary: true, seo: { select: { metaDescription: true } } },
      orderBy: { updatedAt: "desc" },
      take: LIMIT,
    }),
  ]);

  const categories = allCategories.filter((c) => filled.has(c.id));
  const pages = await Promise.all(rawPages.map(async (p) => ({ ...p, title: await renderTokens(p.title, p.updatedAt) })));

  const trustOrder = TRUST_PAGE_SLUGS as readonly string[];
  const trust = pages
    .filter((p) => trustOrder.includes(p.slug))
    .sort((a, b) => trustOrder.indexOf(a.slug) - trustOrder.indexOf(b.slug));
  const link = (title: string, path: string, note?: string | null): LlmsLink => ({ title, url: `${baseUrl}${path}`, note });

  const body = buildLlmsTxt({
    siteName: site.name,
    summary: site.tagline || "Product research and buying guides for shoppers in India.",
    facts: [
      "Audience: shoppers in India; prices are in Indian rupees and products are sold on Amazon.in.",
      `Affiliate status: ${compliance.associateStatement}`,
      "Product facts come from published specifications and the Amazon listing; pros, cons and verdicts are editorial opinion, not hands-on lab tests.",
      "Prices and availability change often; the product page shows when the price was last checked. Confirm the current price on Amazon.in.",
      "Cite the canonical page URLs below. Outbound /go/ links are affiliate redirects and should not be cited.",
    ],
    sections: [
      { title: "About this site", links: trust.map((p) => link(p.title, `/${p.slug}`, p.excerpt)) },
      {
        title: "Buying guides",
        links: guides.filter((g) => g.kind === "BUYING").map((g) => link(g.title, guidePath(g), g.seo?.metaDescription || g.intro)),
      },
      { title: "Product comparisons", links: comparisons.map((c) => link(c.title, `/compare/${c.slug}`, c.seo?.metaDescription || c.summary)) },
      {
        title: "Gift ideas",
        links: guides.filter((g) => g.kind === "GIFT").map((g) => link(g.title, guidePath(g), g.seo?.metaDescription || g.intro)),
      },
      {
        title: "Product categories",
        links: [link("All categories", "/categories"), ...categories.map((c) => link(c.name, `/category/${c.slug}`, c.seo?.metaDescription || c.description))],
      },
      {
        title: "Optional",
        links: [
          link("XML sitemap", "/sitemap.xml", "Every published product, guide, comparison and category page"),
          ...pages.filter((p) => !trustOrder.includes(p.slug)).map((p) => link(p.title, `/${p.slug}`, p.excerpt)),
        ],
      },
    ],
  });

  return new Response(body, {
    headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=3600", "x-robots-tag": "noindex" },
  });
}
