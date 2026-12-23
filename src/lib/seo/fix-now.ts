import "server-only";
import { aiConfigured } from "@/lib/ai/client";
import { fillGaps, hasGaps } from "@/lib/autopilot/gaps";
import { db } from "@/lib/db";
import { productSlugExists, revalidatePublic, runProductSeo } from "@/lib/products/service";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import { BAD_SEO } from "@/lib/autopilot/repair";
import { audit } from "@/lib/audit";
import { completeProductSeo } from "@/lib/seo/complete";
import { verifyCategory } from "@/lib/categories/verify";
import { updateInternalLinks } from "@/lib/seo/related";
import type { SeoReport } from "@/lib/seo/score";
import { slugify, uniqueSlug } from "@/lib/slug";

/** A clean URL for a product whose slug is long or has bad characters, with a 301 from the old one when it is live. */
async function fixSlug(id: string): Promise<string | null> {
  const p = await db.product.findUniqueOrThrow({ where: { id }, select: { slug: true, title: true, status: true } });
  if (p.slug.length <= 75 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) return null;
  const base = slugify(p.slug, 75) || slugify(p.title, 75);
  if (!base || base === p.slug) return null;
  const slug = await uniqueSlug(base, (s) => productSlugExists(s, id));
  await db.product.update({ where: { id }, data: { slug } });
  if (p.status === "PUBLISHED") {
    const from = `/product/${p.slug}`;
    const to = `/product/${slug}`;
    await db.redirect.upsert({ where: { fromPath: from }, create: { fromPath: from, toPath: to, statusCode: 301, note: "Auto: SEO fix cleaned the URL" }, update: { toPath: to, isActive: true } });
    await db.redirect.updateMany({ where: { toPath: from }, data: { toPath: to } });
    revalidatePublic(p.slug);
  }
  return `URL cleaned (/product/${slug}); the old URL redirects`;
}

export type FixNowResult = { before: number | null; after: number; fixed: string[]; open: string[]; problem: string | null };

/**
 * What a person expects from a "Fix SEO" button on one product: fill missing
 * details from real sources, apply the safe fixes, then write the thin or
 * missing texts with the AI writer, and re-score. `open` lists what still
 * needs a person (or could not be done), so the button never claims there is
 * nothing to fix while the score is still low.
 */
export async function fixProductSeoNow(id: string): Promise<FixNowResult> {
  const start = await db.product.findUniqueOrThrow({ where: { id }, select: { seoScore: true } });
  const before = start.seoScore;
  const fixed: string[] = [];
  let problem: string | null = null;
  const ai = await aiConfigured();

  if (await hasGaps(id)) {
    try {
      // A person asked for this product to be fixed, so web research is used even when Autopilot has it off.
      fixed.push(...(await fillGaps(id, { webSearch: true, maySpend: async () => {} })));
    } catch (e) {
      problem = `Missing details could not be filled: ${(e as Error).message}`;
    }
  }

  const r = await completeProductSeo(id, async () => {
    if (!ai) throw new Error("AI writing is off, so thin or missing texts were not written. Add an AI key in AI Settings.");
  });
  fixed.push(...r.fixed);
  problem = r.problem ?? problem;
  const url = await fixSlug(id).catch(() => null);
  if (url) fixed.push(url);

  const report: SeoReport = await runProductSeo(id);
  const p = await db.product.findUniqueOrThrow({ where: { id }, select: { slug: true, status: true } });
  if (p.status === "PUBLISHED" && fixed.length) revalidatePublic(p.slug);
  const open = report.issues.filter((i) => i.severity !== "info").map((i) => i.message);
  return { before, after: report.score, fixed: [...new Set(fixed)], open, problem };
}

/** One plain sentence or two for a toast or a chat message. */
export function describeFix(r: FixNowResult, limit = 4): string {
  const score = r.before === null || r.before === r.after ? `SEO score ${r.after}.` : `SEO score ${r.before} → ${r.after}.`;
  const parts = [score];
  if (r.fixed.length) parts.push(`Fixed: ${r.fixed.join("; ")}.`);
  if (r.problem) parts.push(r.problem);
  if (r.open.length) parts.push(`Still needs you: ${r.open.slice(0, limit).join(" ")}${r.open.length > limit ? ` (+${r.open.length - limit} more in the editor)` : ""}`);
  else if (!r.fixed.length && !r.problem) parts.push("No problems left.");
  return parts.join(" ");
}

const BACKGROUND_LIMIT = 25;

/**
 * "Fix SEO for all products": the quick fixes for every product now, then the
 * full fix (missing details, AI writing) for up to 25 weak products, which the
 * caller runs in the background with `after()` because it takes minutes.
 */
export async function fixAllSeo(adminId: string): Promise<{ message: string; background: () => Promise<void> }> {
  const products = await db.product.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true } });
  let fixes = 0;
  for (const { id } of products) {
    const { changes, published, slug } = await applySeoFixes(id);
    fixes += changes.length;
    if (published && changes.length) revalidatePublic(slug);
  }
  const weak = await db.product.findMany({
    where: { status: { not: "ARCHIVED" }, OR: [{ seoScore: { lt: BAD_SEO } }, { seoScore: null }] },
    orderBy: { seoScore: "asc" },
    select: { id: true },
    take: BACKGROUND_LIMIT,
  });
  const ai = await aiConfigured();
  await audit({ adminId, action: "seo.autofix", details: { products: products.length, fixes, writing: weak.length } });
  // Categories picked by matching words at import are checked for the rest too (the weak ones are checked in their fix).
  const unchecked = await db.product.findMany({
    where: {
      status: { not: "ARCHIVED" },
      id: { notIn: weak.map((w) => w.id) },
      categoryByPerson: { not: true },
      OR: [{ categoryCheckedAt: null }, { categoryCheckedAt: { isSet: false } }],
    },
    select: { id: true, slug: true, status: true },
    take: 100,
  });
  const background = async () => {
    for (const { id } of weak) {
      try {
        await fixProductSeoNow(id);
      } catch (e) {
        console.error(`[seo] fix ${id}`, e);
      }
    }
    for (const p of unchecked) {
      try {
        if ((await verifyCategory(p.id)) && p.status === "PUBLISHED") {
          await updateInternalLinks(p.id);
          revalidatePublic(p.slug);
        }
      } catch (e) {
        console.error(`[category] ${p.id}`, e);
      }
    }
  };
  return {
    message:
      `Checked ${products.length} product(s) and applied ${fixes} quick fix(es).` +
      (weak.length
        ? ai
          ? ` Now writing missing texts with AI for the ${weak.length} weakest and checking ${unchecked.length} product categories in the background (about a minute each); scores update as each one finishes.` +
            (weak.length === BACKGROUND_LIMIT ? " Click again later for the next batch." : "")
          : ` ${weak.length} still score under ${BAD_SEO} and need texts written, but AI writing is off: add an AI key in AI Settings.`
        : ` All products score ${BAD_SEO} or more.` + (ai && unchecked.length ? ` Checking ${unchecked.length} product categories in the background.` : "")),
    background: ai ? background : async () => {},
  };
}
