import "server-only";
import { db } from "@/lib/db";
import { normalizeText } from "@/lib/seo/text";

const MAX_RELATED = 8;

function tokens(s: string) {
  return new Set(normalizeText(s).split(" ").filter((w) => w.length > 2));
}

function overlap(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.min(a.size, b.size);
}

type Candidate = {
  id: string;
  title: string;
  brand: string | null;
  primaryCategoryId: string | null;
  categories: { categoryId: string }[];
  tags: { id: string }[];
};

/**
 * Recomputes "related products" (internal links) for one published product,
 * based on shared categories, tags, brand and title similarity.
 */
export async function recomputeRelated(productId: string): Promise<string[]> {
  const product = await db.product.findUnique({
    where: { id: productId },
    include: { categories: true, tags: true, primaryCategory: { select: { parentId: true } } },
  });
  if (!product) return [];
  if (product.status !== "PUBLISHED") {
    await db.productRelation.deleteMany({ where: { fromId: productId } });
    return [];
  }
  const catIds = new Set([product.primaryCategoryId, ...product.categories.map((c) => c.categoryId)].filter(Boolean) as string[]);
  if (product.primaryCategory?.parentId) catIds.add(product.primaryCategory.parentId);
  const tagIds = new Set(product.tags.map((t) => t.id));

  const candidates: Candidate[] = await db.product.findMany({
    where: {
      id: { not: productId },
      status: "PUBLISHED",
      OR: [
        { primaryCategoryId: { in: [...catIds] } },
        { categories: { some: { categoryId: { in: [...catIds] } } } },
        { tags: { some: { id: { in: [...tagIds] } } } },
        ...(product.brand ? [{ brand: product.brand }] : []),
      ],
    },
    select: {
      id: true,
      title: true,
      brand: true,
      primaryCategoryId: true,
      categories: { select: { categoryId: true } },
      tags: { select: { id: true } },
    },
    take: 300,
    orderBy: { publishedAt: "desc" },
  });

  const myTokens = tokens(product.title);
  const scored = candidates
    .map((c) => {
      let score = 0;
      const reasons: string[] = [];
      if (c.primaryCategoryId && c.primaryCategoryId === product.primaryCategoryId) {
        score += 3;
        reasons.push("same category");
      } else if (c.categories.some((x) => catIds.has(x.categoryId)) || (c.primaryCategoryId && catIds.has(c.primaryCategoryId))) {
        score += 1.5;
        reasons.push("related category");
      }
      const sharedTags = c.tags.filter((t) => tagIds.has(t.id)).length;
      if (sharedTags) {
        score += Math.min(3, sharedTags);
        reasons.push("shared tags");
      }
      if (product.brand && c.brand && c.brand.toLowerCase() === product.brand.toLowerCase()) {
        score += 1;
        reasons.push("same brand");
      }
      score += overlap(myTokens, tokens(c.title)) * 2;
      return { id: c.id, score, reason: reasons.join(", ") || "similar title" };
    })
    .filter((c) => c.score >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RELATED);

  await db.$transaction([
    db.productRelation.deleteMany({ where: { fromId: productId } }),
    // MongoDB rejects an empty createMany (a product with nothing related yet).
    ...(scored.length
      ? [db.productRelation.createMany({ data: scored.map((s) => ({ fromId: productId, toId: s.id, score: s.score, reason: s.reason })) })]
      : []),
  ]);
  return scored.map((s) => s.id);
}

/** Recomputes relations for a product and refreshes the products it links to. */
export async function updateInternalLinks(productId: string) {
  const related = await recomputeRelated(productId);
  for (const id of related.slice(0, 5)) {
    await recomputeRelated(id);
  }
  return related;
}
