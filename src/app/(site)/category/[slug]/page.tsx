import Link from "next/link";
import { db } from "@/lib/db";
import { categoryDescendants, categoryTrail, getShownCategories, getSiteConfig, listProducts, redirectOrNotFound } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ProductGrid } from "@/components/site/product-card";
import { Pagination } from "@/components/site/pagination";
import { Markdown } from "@/components/site/markdown";
import { CompareToggle } from "@/components/site/compare-tray";
import { JsonLd } from "@/components/site/json-ld";
import { guidePath } from "@/lib/content/guide-path";
import type { Prisma } from "@prisma/client";

const PER_PAGE = 24;
const SORTS = { newest: { publishedAt: "desc" }, az: { title: "asc" }, updated: { updatedAt: "desc" } } as const;

async function load(slug: string) {
  return db.category.findFirst({
    where: { slug, isActive: true },
    include: { seo: true, relatedTo: { where: { isActive: true }, select: { id: true, name: true, slug: true } } },
  });
}

export async function generateMetadata({ params, searchParams }: PageProps<"/category/[slug]">) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const c = await load(slug);
  if (!c) return {};
  const page = Math.max(1, Number(sp.page) || 1);
  const filtered = !!(sp.brand || (sp.sort && sp.sort !== "newest"));
  return buildMetadata({
    title: (c.seo?.metaTitle || c.name) + (page > 1 ? ` – Page ${page}` : ""),
    absoluteTitle: !!c.seo?.metaTitle && page === 1,
    description: c.seo?.metaDescription || c.description?.slice(0, 160),
    // Each paginated page is canonical to itself; filtered/sorted views point to the unfiltered page.
    path: `/category/${c.slug}${page > 1 && !filtered ? `?page=${page}` : ""}`,
    image: c.imageUrl,
    // An empty category page is thin: it stays out of search results until it holds a published product.
    noindex: c.seo?.noindex || !(await hasPublishedProducts(c.id)),
  });
}

async function hasPublishedProducts(id: string) {
  const ids = await categoryDescendants(id);
  const links = await db.productCategory.findMany({ where: { categoryId: { in: ids } }, select: { productId: true }, take: 500 });
  const n = await db.product.count({ where: { status: "PUBLISHED", OR: [{ primaryCategoryId: { in: ids } }, { id: { in: links.map((l) => l.productId) } }] }, take: 1 });
  return n > 0;
}

export default async function CategoryPage({ params, searchParams }: PageProps<"/category/[slug]">) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const c = await load(slug);
  if (!c) return redirectOrNotFound(`/category/${slug}`);

  const page = Math.max(1, Number(sp.page) || 1);
  const sort = (typeof sp.sort === "string" && sp.sort in SORTS ? sp.sort : "newest") as keyof typeof SORTS;
  const brand = typeof sp.brand === "string" ? sp.brand.slice(0, 80) : undefined;

  const ids = await categoryDescendants(c.id);
  // Look up linked products through the indexed join collection first. A relation
  // filter (categories: { some }) makes MongoDB join every product, which gets slow.
  const links = await db.productCategory.findMany({ where: { categoryId: { in: ids } }, select: { productId: true, categoryId: true, isFeatured: true } });
  const linkedIds = [...new Set(links.map((l) => l.productId))];
  const featuredIds = links.filter((l) => l.categoryId === c.id && l.isFeatured).map((l) => l.productId);
  const where: Prisma.ProductWhereInput = {
    status: "PUBLISHED",
    OR: [{ primaryCategoryId: { in: ids } }, { id: { in: linkedIds } }],
    ...(brand ? { brand: { equals: brand, mode: "insensitive" } } : {}),
  };

  const [{ baseUrl }, trail, all, total, brands, guides, products, featured] = await Promise.all([
    getSiteConfig(),
    categoryTrail(c.id),
    getShownCategories(),
    db.product.count({ where }),
    db.product.groupBy({
      by: ["brand"],
      where: { status: "PUBLISHED", brand: { not: null }, OR: where.OR },
      _count: { _all: true },
      orderBy: { _count: { brand: "desc" } },
      take: 20,
    }),
    db.buyingGuide.findMany({ where: { status: "PUBLISHED", categoryId: { in: ids } }, select: { title: true, slug: true, kind: true }, take: 6, orderBy: { publishedAt: "desc" } }),
    listProducts({ where, orderBy: SORTS[sort], take: PER_PAGE, skip: (page - 1) * PER_PAGE }),
    page === 1 && !brand && featuredIds.length > 0 ? listProducts({ where: { id: { in: featuredIds } }, take: 4 }) : Promise.resolve([]),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / PER_PAGE));
  if (page > pageCount && total > 0) return redirectOrNotFound(`/category/${slug}?page=${page}`);
  const children = all.filter((x) => x.parentId === c.id);
  const related = c.relatedTo.filter((r) => all.some((x) => x.id === r.id));
  const pageUrl = `${baseUrl}/category/${c.slug}${page > 1 ? `?page=${page}` : ""}`;

  const qs = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = { sort: sort === "newest" ? undefined : sort, brand, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    const s = q.toString();
    return `/category/${c.slug}${s ? `?${s}` : ""}`;
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      {!brand && sort === "newest" ? (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "@id": `${pageUrl}#page`,
            url: pageUrl,
            name: c.seo?.metaTitle || c.name,
            ...(c.seo?.metaDescription || c.description ? { description: (c.seo?.metaDescription || c.description || "").slice(0, 300) } : {}),
            isPartOf: { "@id": `${baseUrl}/#website` },
            inLanguage: "en-IN",
            mainEntity: {
              "@type": "ItemList",
              numberOfItems: total,
              itemListElement: products.map((p, i) => ({
                "@type": "ListItem",
                position: (page - 1) * PER_PAGE + i + 1,
                url: `${baseUrl}/product/${p.slug}`,
                name: p.title,
              })),
            },
          }}
        />
      ) : null}
      <Breadcrumbs baseUrl={baseUrl} items={trail.map((t, i) => ({ name: t.name, href: i < trail.length - 1 ? `/category/${t.slug}` : undefined }))} />
      <header className="mb-6 space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{c.name}</h1>
        {page === 1 && c.description ? <Markdown className="max-w-3xl text-muted-foreground">{c.description}</Markdown> : null}
      </header>

      {children.length ? (
        <nav aria-label="Subcategories" className="mb-6 flex flex-wrap gap-2">
          {children.map((ch) => (
            <Link key={ch.id} href={`/category/${ch.slug}`} className="rounded-full border px-4 py-1.5 text-sm hover:border-primary hover:text-primary">
              {ch.name}
            </Link>
          ))}
        </nav>
      ) : null}

      {featured.length ? (
        <section className="mb-8" aria-labelledby="featured-h">
          <h2 id="featured-h" className="mb-3 text-lg font-semibold">
            Featured in {c.name}
          </h2>
          <ProductGrid products={featured} />
        </section>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="text-muted-foreground">
          {total} product{total === 1 ? "" : "s"}
          {brand ? ` from ${brand}` : ""}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Sort:</span>
          {(
            [
              ["newest", "Newest"],
              ["az", "A–Z"],
              ["updated", "Recently updated"],
            ] as const
          ).map(([k, label]) => (
            <Link key={k} href={qs({ sort: k === "newest" ? undefined : k, page: undefined })} rel="nofollow" className={k === sort ? "font-semibold text-primary" : "hover:underline"}>
              {label}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <aside className="space-y-6">
          {brands.length > 1 ? (
            <div>
              <div className="mb-2 text-sm font-semibold">Brand</div>
              <ul className="space-y-1 text-sm">
                <li>
                  <Link href={qs({ brand: undefined })} rel="nofollow" className={!brand ? "font-semibold text-primary" : "hover:underline"}>
                    All brands
                  </Link>
                </li>
                {brands.map((b) => (
                  <li key={b.brand}>
                    <Link href={qs({ brand: b.brand! })} rel="nofollow" className={brand?.toLowerCase() === b.brand!.toLowerCase() ? "font-semibold text-primary" : "hover:underline"}>
                      {b.brand} <span className="text-muted-foreground">({b._count._all})</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {guides.length ? (
            <div>
              <div className="mb-2 text-sm font-semibold">Buying guides</div>
              <ul className="space-y-1.5 text-sm">
                {guides.map((g) => (
                  <li key={g.slug}>
                    <Link href={guidePath(g)} className="text-primary hover:underline">
                      {g.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {related.length ? (
            <div>
              <div className="mb-2 text-sm font-semibold">Related categories</div>
              <ul className="space-y-1.5 text-sm">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/category/${r.slug}`} className="hover:underline">
                      {r.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
        <div>
          {products.length ? (
            <ProductGrid products={products} compare={(p) => <CompareToggle id={p.id} title={p.title} />} />
          ) : (
            <p className="rounded-xl border p-8 text-center text-muted-foreground">No products in this category yet.</p>
          )}
          <Pagination page={page} pageCount={pageCount} basePath={`/category/${c.slug}`} params={{ sort: sort === "newest" ? undefined : sort, brand }} />
        </div>
      </div>
    </div>
  );
}
