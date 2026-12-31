import "server-only";
import { cache } from "react";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { amazonDataFresh, offerFresh } from "@/lib/amazon/sync";
import { siteUrl } from "@/lib/env";
import { withAncestors, withoutEmptySections } from "@/lib/public/visible";
import type { Prisma } from "@prisma/client";

/** Site-wide settings used by every public page (cached per request). */
export const getSiteConfig = cache(async () => {
  const [site, compliance, amazon, seo, google, flipkart] = await Promise.all([
    getSettings("site"),
    getSettings("compliance"),
    getSettings("amazon"),
    getSettings("seo"),
    getSettings("google"),
    getSettings("flipkart"),
  ]);
  return { site, compliance, amazon, seo, google, flipkart, baseUrl: (site.url || siteUrl()).replace(/\/$/, "") };
});

const EMPTYABLE = [
  { href: "/guides", has: () => db.buyingGuide.findFirst({ where: { status: "PUBLISHED", kind: "BUYING" }, select: { id: true } }) },
  { href: "/gifts", has: () => db.buyingGuide.findFirst({ where: { status: "PUBLISHED", kind: "GIFT" }, select: { id: true } }) },
  { href: "/blog", has: () => db.page.findFirst({ where: { status: "PUBLISHED", type: "BLOG" }, select: { id: true } }) },
];

/** Sections (/guides, /gifts, /blog) with nothing published yet: they are left out of the menus and search results. */
export const emptySections = cache(async () => {
  const found = await Promise.all(EMPTYABLE.map((s) => s.has()));
  return EMPTYABLE.filter((_, i) => !found[i]).map((s) => s.href);
});

/** Menus, without links to sections that are still empty. They come back by themselves with the first published page. */
export const getMenus = cache(async () => {
  const [all, empty] = await Promise.all([db.menuItem.findMany({ orderBy: [{ location: "asc" }, { position: "asc" }] }), emptySections()]);
  const items = withoutEmptySections(all, empty);
  const tree = (location: string) => {
    const top = items.filter((i) => i.location === location && !i.parentId);
    return top.map((t) => ({ ...t, children: items.filter((c) => c.parentId === t.id) }));
  };
  return { header: tree("HEADER"), footer: tree("FOOTER") };
});

// ---------------------------------------------------------------- product cards

export const productCardSelect = {
  id: true,
  slug: true,
  title: true,
  brand: true,
  shortDescription: true,
  dataSource: true,
  apiFetchedAt: true,
  priceDisplay: true,
  offerFetchedAt: true,
  availabilityText: true,
  primaryCategory: { select: { name: true, slug: true } },
  images: { orderBy: [{ isPrimary: "desc" }, { position: "asc" }], take: 1, select: { url: true, alt: true, source: true, width: true, height: true } },
} satisfies Prisma.ProductSelect;

export type ProductCardRow = Prisma.ProductGetPayload<{ select: typeof productCardSelect }>;

export type ProductCardData = {
  id: string;
  slug: string;
  title: string;
  brand: string | null;
  shortDescription: string | null;
  category: { name: string; slug: string } | null;
  image: { url: string; alt: string } | null;
  price: { display: string; at: Date } | null;
};

/**
 * Applies the display rules to a product row:
 *  - Amazon images are hotlinked and only shown while the API data is fresh (≤ itemCacheHours).
 *  - Prices are only shown when enabled and the offer is fresh (≤ offerCacheMinutes), always with a timestamp.
 */
export async function toCard(p: ProductCardRow): Promise<ProductCardData> {
  const { amazon } = await getSiteConfig();
  const fresh = amazonDataFresh(p.apiFetchedAt, amazon.itemCacheHours);
  const img = p.images.find((i) => i.source !== "AMAZON_API" || fresh) ?? null;
  const showPrice = amazon.showPrices && p.priceDisplay && p.offerFetchedAt && offerFresh(p.offerFetchedAt, amazon.offerCacheMinutes);
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    brand: p.brand,
    shortDescription: p.shortDescription,
    category: p.primaryCategory,
    image: img ? { url: img.url, alt: img.alt || p.title } : null,
    price: showPrice ? { display: p.priceDisplay!, at: p.offerFetchedAt! } : null,
  };
}

export async function toCards(rows: ProductCardRow[]) {
  return Promise.all(rows.map(toCard));
}

export const PUBLISHED = { status: "PUBLISHED" } as const;

export async function listProducts(opts: {
  where?: Prisma.ProductWhereInput;
  orderBy?: Prisma.ProductOrderByWithRelationInput | Prisma.ProductOrderByWithRelationInput[];
  take?: number;
  skip?: number;
}) {
  const rows = await db.product.findMany({
    where: { ...PUBLISHED, ...opts.where },
    orderBy: opts.orderBy ?? { publishedAt: "desc" },
    take: opts.take ?? 12,
    skip: opts.skip,
    select: productCardSelect,
  });
  return toCards(rows);
}

// ---------------------------------------------------------------- categories

export const getCategoryTree = cache(async () => {
  const cats = await db.category.findMany({
    where: { isActive: true },
    orderBy: [{ position: "asc" }, { name: "asc" }],
    select: { id: true, name: true, slug: true, parentId: true, description: true, imageUrl: true, imageAlt: true, isFeatured: true },
  });
  return cats;
});

/** Ids of categories that hold a published product, themselves or in a subcategory. */
export const getFilledCategoryIds = cache(async () => {
  const [cats, primary, links] = await Promise.all([
    getCategoryTree(),
    db.product.findMany({ where: { status: "PUBLISHED", primaryCategoryId: { not: null } }, select: { primaryCategoryId: true }, distinct: ["primaryCategoryId"] }),
    db.productCategory.findMany({ where: { product: { status: "PUBLISHED" } }, select: { categoryId: true }, distinct: ["categoryId"] }),
  ]);
  return withAncestors(cats, [...primary.map((p) => p.primaryCategoryId!), ...links.map((l) => l.categoryId)]);
});

/** The category tree as visitors see it: empty categories are left out until they get a product. */
export const getShownCategories = cache(async () => {
  const [cats, filled] = await Promise.all([getCategoryTree(), getFilledCategoryIds()]);
  return cats.filter((c) => filled.has(c.id));
});

/** All descendant ids of a category (inclusive). */
export async function categoryDescendants(id: string) {
  const all = await getCategoryTree();
  const out = new Set([id]);
  let added = true;
  while (added) {
    added = false;
    for (const c of all) {
      if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
        out.add(c.id);
        added = true;
      }
    }
  }
  return [...out];
}

export async function categoryTrail(id: string | null) {
  const all = await getCategoryTree();
  const trail: { name: string; slug: string }[] = [];
  let cur = all.find((c) => c.id === id);
  for (let i = 0; cur && i < 20; i++) {
    trail.unshift({ name: cur.name, slug: cur.slug });
    cur = all.find((c) => c.id === cur!.parentId);
  }
  return trail;
}

// ---------------------------------------------------------------- redirects

/** Looks up an admin-managed redirect for a path. */
export async function findRedirect(path: string) {
  const r = await db.redirect.findFirst({ where: { fromPath: path, isActive: true } });
  if (!r) return null;
  await db.redirect.update({ where: { id: r.id }, data: { hits: { increment: 1 } } }).catch(() => undefined);
  return r;
}

/** Follows an admin redirect for the path if one exists, otherwise renders the 404 page. */
export async function redirectOrNotFound(path: string): Promise<never> {
  const r = await findRedirect(path);
  if (r) {
    if (r.statusCode === 302 || r.statusCode === 307) redirect(r.toPath);
    permanentRedirect(r.toPath);
  }
  notFound();
}
