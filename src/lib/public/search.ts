import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { categoryDescendants, productCardSelect, toCards } from "@/lib/public/data";

/** Turns free text into a safe prefix tsquery: "noise cancel" → "noise:* & cancel:*". */
export function toPrefixQuery(q: string): string | null {
  const words = q
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    .slice(0, 8);
  return words.length ? words.map((w) => `${w}:*`).join(" & ") : null;
}

export type SearchSort = "relevance" | "newest" | "az";

export async function searchProducts(opts: { q: string; categorySlug?: string; brand?: string; sort?: SearchSort; page?: number; perPage?: number }) {
  const perPage = opts.perPage ?? 24;
  const page = Math.max(1, opts.page ?? 1);
  const q = opts.q.trim().slice(0, 120);
  const tsq = toPrefixQuery(q);

  let categoryIds: string[] | null = null;
  if (opts.categorySlug) {
    const c = await db.category.findUnique({ where: { slug: opts.categorySlug }, select: { id: true } });
    categoryIds = c ? await categoryDescendants(c.id) : [];
  }

  const conds: Prisma.Sql[] = [Prisma.sql`p."status" = 'PUBLISHED'`];
  if (tsq) {
    // Full-text match, or a fuzzy title match for typos.
    conds.push(Prisma.sql`(p."searchVector" @@ to_tsquery('simple', ${tsq}) OR similarity(p."title", ${q}) > 0.3)`);
  }
  if (categoryIds) {
    conds.push(
      categoryIds.length
        ? Prisma.sql`(p."primaryCategoryId" IN (${Prisma.join(categoryIds)}) OR EXISTS (SELECT 1 FROM "ProductCategory" pc WHERE pc."productId" = p."id" AND pc."categoryId" IN (${Prisma.join(categoryIds)})))`
        : Prisma.sql`false`,
    );
  }
  // Brand facet counts use every filter except the brand itself.
  const facetConds = [...conds];
  if (opts.brand) conds.push(Prisma.sql`lower(p."brand") = lower(${opts.brand})`);
  const where = Prisma.join(conds, " AND ");
  const order =
    opts.sort === "newest"
      ? Prisma.sql`p."publishedAt" DESC NULLS LAST`
      : opts.sort === "az"
        ? Prisma.sql`p."title" ASC`
        : tsq
          ? Prisma.sql`(ts_rank(p."searchVector", to_tsquery('simple', ${tsq})) + similarity(p."title", ${q})) DESC, p."publishedAt" DESC NULLS LAST`
          : Prisma.sql`p."publishedAt" DESC NULLS LAST`;

  const [countRow, idRows] = await Promise.all([
    db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM "Product" p WHERE ${where}`,
    db.$queryRaw<{ id: string }[]>`SELECT p."id" FROM "Product" p WHERE ${where} ORDER BY ${order} LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
  ]);
  const total = Number(countRow[0]?.n ?? 0);
  const ids = idRows.map((r) => r.id);
  const rows = ids.length ? await db.product.findMany({ where: { id: { in: ids } }, select: productCardSelect }) : [];
  const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r);

  const brands = await db.$queryRaw<{ brand: string; n: bigint }[]>`
    SELECT p."brand" AS brand, count(*)::bigint AS n FROM "Product" p
    WHERE ${Prisma.join(facetConds, " AND ")} AND p."brand" IS NOT NULL
    GROUP BY p."brand" ORDER BY n DESC LIMIT 15`;

  return {
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / perPage)),
    products: await toCards(ordered),
    brands: brands.map((b) => ({ brand: b.brand, count: Number(b.n) })),
  };
}

export async function suggest(q: string) {
  const term = q.trim().slice(0, 80);
  const tsq = toPrefixQuery(term);
  if (!tsq) return [];
  const [products, cats, guides] = await Promise.all([
    db.$queryRaw<{ title: string; slug: string; brand: string | null }[]>`
      SELECT p."title", p."slug", p."brand" FROM "Product" p
      WHERE p."status" = 'PUBLISHED' AND (p."searchVector" @@ to_tsquery('simple', ${tsq}) OR similarity(p."title", ${term}) > 0.3)
      ORDER BY ts_rank(p."searchVector", to_tsquery('simple', ${tsq})) + similarity(p."title", ${term}) DESC
      LIMIT 6`,
    db.category.findMany({ where: { isActive: true, name: { contains: term, mode: "insensitive" } }, select: { name: true, slug: true }, take: 3 }),
    db.buyingGuide.findMany({ where: { status: "PUBLISHED", title: { contains: term, mode: "insensitive" } }, select: { title: true, slug: true }, take: 3 }),
  ]);
  return [
    ...cats.map((c) => ({ type: "category" as const, title: c.name, href: `/category/${c.slug}` })),
    ...products.map((p) => ({ type: "product" as const, title: p.title, href: `/product/${p.slug}`, meta: p.brand ?? undefined })),
    ...guides.map((g) => ({ type: "guide" as const, title: g.title, href: `/guides/${g.slug}` })),
  ];
}
