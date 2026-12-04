import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { asDocs, escapeRegex, rawId, rawNum } from "@/lib/mongo";
import { guidePath } from "@/lib/content/guide-path";
import { categoryDescendants, productCardSelect, toCards } from "@/lib/public/data";

/**
 * Product search on MongoDB. Every word must appear (as a word prefix or
 * inside a word) in the title, brand or Amazon title; an exact ASIN also
 * matches. Results are ranked by how well the title matches. To scale to a
 * very large catalogue, swap the matcher for Atlas Search ($search).
 */

/** Splits free text into search words: "Noise-cancel 5000" → ["noise", "cancel", "5000"]. */
export function searchWords(q: string): string[] {
  return q
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    .slice(0, 8);
}

/** Runs a raw aggregation on the Product collection. */
const productAgg = (pipeline: object[]) => db.product.aggregateRaw({ pipeline: pipeline as Prisma.InputJsonValue[] });

const TEXT_FIELDS = ["title", "brand", "sourceTitle"] as const;

function matchFor(words: string[]) {
  return words.map((w) => {
    const re = { $regex: escapeRegex(w), $options: "i" };
    const or: Record<string, unknown>[] = TEXT_FIELDS.map((f) => ({ [f]: re }));
    if (/^[a-z0-9]{10}$/i.test(w)) or.push({ asin: w.toUpperCase() });
    return { $or: or };
  });
}

/** Relevance: full phrase in title > title starts with first word > per-word title hits > brand hit. */
function scoreStage(q: string, words: string[]) {
  const has = (field: string, pattern: string) => ({
    $cond: [{ $regexMatch: { input: { $ifNull: [`$${field}`, ""] }, regex: pattern, options: "i" } }, 1, 0],
  });
  return {
    $addFields: {
      _score: {
        $add: [
          { $multiply: [has("title", escapeRegex(q)), 4] },
          { $multiply: [has("title", `^${escapeRegex(words[0] ?? "")}`), 2] },
          ...words.map((w) => has("title", `\\b${escapeRegex(w)}`)),
          ...words.map((w) => has("brand", `^${escapeRegex(w)}`)),
        ],
      },
    },
  };
}

export type SearchSort = "relevance" | "newest" | "az";

export async function searchProducts(opts: { q: string; categorySlug?: string; brand?: string; sort?: SearchSort; page?: number; perPage?: number }) {
  const perPage = opts.perPage ?? 24;
  const page = Math.max(1, opts.page ?? 1);
  const q = opts.q.trim().slice(0, 120);
  const words = searchWords(q);

  const and: Record<string, unknown>[] = [{ status: "PUBLISHED" }, ...matchFor(words)];
  if (opts.categorySlug) {
    const c = await db.category.findUnique({ where: { slug: opts.categorySlug }, select: { id: true } });
    const categoryIds = c ? await categoryDescendants(c.id) : [];
    const linked = categoryIds.length
      ? await db.productCategory.findMany({ where: { categoryId: { in: categoryIds } }, select: { productId: true } })
      : [];
    and.push({ $or: [{ primaryCategoryId: { $in: categoryIds } }, { _id: { $in: linked.map((l) => l.productId) } }] });
  }
  // Brand facet counts use every filter except the brand itself.
  const facetMatch = { $and: [...and] };
  if (opts.brand) and.push({ brand: { $regex: `^${escapeRegex(opts.brand)}$`, $options: "i" } });
  const match = { $and: and };

  const sort =
    opts.sort === "newest"
      ? { publishedAt: -1, _id: 1 }
      : opts.sort === "az"
        ? { title: 1, _id: 1 }
        : words.length
          ? { _score: -1, publishedAt: -1, _id: 1 }
          : { publishedAt: -1, _id: 1 };

  const [result, brandRows] = await Promise.all([
    productAgg([
      { $match: match },
      ...(words.length ? [scoreStage(q, words)] : []),
      {
        $facet: {
          total: [{ $count: "n" }],
          ids: [{ $sort: sort }, { $skip: (page - 1) * perPage }, { $limit: perPage }, { $project: { _id: 1 } }],
        },
      },
    ]),
    productAgg([
      { $match: { $and: [facetMatch, { brand: { $nin: [null, ""] } }] } },
      { $group: { _id: "$brand", n: { $sum: 1 } } },
      { $sort: { n: -1, _id: 1 } },
      { $limit: 15 },
    ]),
  ]);

  const facet = asDocs(result)[0] as { total?: unknown[]; ids?: unknown[] } | undefined;
  const total = rawNum((asDocs(facet?.total)[0] ?? {}).n ?? 0);
  const ids = asDocs(facet?.ids).map(rawId);
  const rows = ids.length ? await db.product.findMany({ where: { id: { in: ids } }, select: productCardSelect }) : [];
  const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r);

  return {
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / perPage)),
    products: await toCards(ordered),
    brands: asDocs(brandRows).map((b) => ({ brand: String(b._id), count: rawNum(b.n) })),
  };
}

export async function suggest(q: string) {
  const term = q.trim().slice(0, 80);
  const words = searchWords(term);
  if (!words.length) return [];
  const [productRows, cats, guides] = await Promise.all([
    productAgg([
      { $match: { $and: [{ status: "PUBLISHED" }, ...matchFor(words)] } },
      scoreStage(term, words),
      { $sort: { _score: -1, publishedAt: -1 } },
      { $limit: 6 },
      { $project: { title: 1, slug: 1, brand: 1 } },
    ]),
    db.category.findMany({ where: { isActive: true, name: { contains: term, mode: "insensitive" } }, select: { name: true, slug: true }, take: 3 }),
    db.buyingGuide.findMany({ where: { status: "PUBLISHED", title: { contains: term, mode: "insensitive" } }, select: { title: true, slug: true, kind: true }, take: 3 }),
  ]);
  const products = asDocs(productRows).map((p) => ({ title: String(p.title), slug: String(p.slug), brand: p.brand ? String(p.brand) : null }));
  return [
    ...cats.map((c) => ({ type: "category" as const, title: c.name, href: `/category/${c.slug}` })),
    ...products.map((p) => ({ type: "product" as const, title: p.title, href: `/product/${p.slug}`, meta: p.brand ?? undefined })),
    ...guides.map((g) => ({ type: "guide" as const, title: g.title, href: guidePath(g) })),
  ];
}
