import "server-only";
import type { Prisma } from "@prisma/client";
import { countActions, MIN_ACTIONS, rankSignals, type Activity, type Tally } from "@/lib/audience/signals";
import { db } from "@/lib/db";
import { asDocs, mDate, rawNum, type RawDoc } from "@/lib/mongo";

/**
 * Reads what visitors did on this site from the records it already keeps: page
 * views, clicks to the stores and on-site searches. They are cookieless, and
 * only totals leave this file, never anything about one visitor.
 */

const DAY = 86_400_000;
export const AUDIENCE_DAYS = 60;
const HALF_LIFE_DAYS = 14;
/** One visitor reloading a page all day is not wide interest. */
const MAX_PER_VISITOR = 3;

const NONE: Tally = { count: 0, recent: 0 };
const tally = (d: RawDoc | undefined): Tally => (d ? { count: rawNum(d.count), recent: rawNum(d.recent) } : NONE);

const fading = (now: Date) => ({ $pow: [0.5, { $divide: [{ $subtract: [mDate(now), "$createdAt"] }, HALF_LIFE_DAYS * DAY] }] });

/** Per product or page: visits, counting each daily visitor at most three times. */
function perEntity(field: string, match: object, now: Date): Prisma.InputJsonValue[] {
  return [
    { $match: { createdAt: { $gte: mDate(new Date(now.getTime() - AUDIENCE_DAYS * DAY)) }, ...match } },
    { $group: { _id: { entity: `$${field}`, visitor: "$visitorHash", type: "$pageType" }, n: { $sum: 1 }, fade: { $avg: fading(now) } } },
    { $addFields: { n: { $min: ["$n", MAX_PER_VISITOR] } } },
    { $group: { _id: { entity: "$_id.entity", type: "$_id.type" }, count: { $sum: "$n" }, recent: { $sum: { $multiply: ["$n", "$fade"] } } } },
    { $sort: { recent: -1 } },
    { $limit: 500 },
  ] as unknown as Prisma.InputJsonValue[];
}

const entityOf = (d: RawDoc) => String((d._id as { entity?: unknown }).entity);
const typeOf = (d: RawDoc) => String((d._id as { type?: unknown }).type);

async function readActivity(now: Date): Promise<Activity> {
  const [viewRows, clickRows, searchRows] = await Promise.all([
    db.pageView.aggregateRaw({ pipeline: perEntity("entityId", { pageType: { $in: ["product", "category", "guide", "gift"] }, entityId: { $ne: null } }, now) }),
    db.affiliateClick.aggregateRaw({ pipeline: perEntity("productId", {}, now) }),
    db.searchQuery.aggregateRaw({
      pipeline: [
        { $match: { createdAt: { $gte: mDate(new Date(now.getTime() - AUDIENCE_DAYS * DAY)) } } },
        { $group: { _id: "$query", count: { $sum: 1 }, recent: { $sum: fading(now) }, results: { $max: "$resultCount" } } },
        { $sort: { recent: -1 } },
        { $limit: 200 },
      ] as unknown as Prisma.InputJsonValue[],
    }),
  ]);
  const views = asDocs(viewRows);
  const viewsOf = (...types: string[]) => new Map(views.filter((v) => types.includes(typeOf(v))).map((v) => [entityOf(v), v]));
  const productViews = viewsOf("product");
  const categoryViews = viewsOf("category");
  const guideViews = viewsOf("guide", "gift");
  const clicks = new Map(asDocs(clickRows).map((c) => [entityOf(c), c]));

  const [products, categories, guides] = await Promise.all([
    db.product.findMany({
      where: { id: { in: [...new Set([...productViews.keys(), ...clicks.keys()])] } },
      select: { id: true, title: true, primaryCategory: { select: { name: true } } },
    }),
    db.category.findMany({ where: { isActive: true }, select: { id: true, name: true, _count: { select: { primaryProducts: { where: { status: "PUBLISHED" } } } } } }),
    db.buyingGuide.findMany({ where: { id: { in: [...guideViews.keys()] } }, select: { id: true, title: true } }),
  ]);
  return {
    searches: asDocs(searchRows).map((s) => ({ query: String(s._id), results: rawNum(s.results), ...tally(s) })),
    products: products.map((p) => ({ title: p.title, category: p.primaryCategory?.name ?? null, views: tally(productViews.get(p.id)), clicks: tally(clicks.get(p.id)) })),
    categories: categories.map((c) => ({ name: c.name, productCount: c._count.primaryProducts, views: tally(categoryViews.get(c.id)) })),
    guides: guides.map((g) => ({ title: g.title, views: tally(guideViews.get(g.id)) })),
  };
}

export async function getAudienceInterests() {
  const activity = await readActivity(new Date());
  const actions = countActions(activity);
  return { days: AUDIENCE_DAYS, needed: MIN_ACTIONS, enough: actions.total >= MIN_ACTIONS, actions, signals: rankSignals(activity) };
}
