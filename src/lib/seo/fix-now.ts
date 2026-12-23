import "server-only";
import { aiConfigured } from "@/lib/ai/client";
import { fillGaps, hasGaps } from "@/lib/autopilot/gaps";
import { db } from "@/lib/db";
import { revalidatePublic, runProductSeo } from "@/lib/products/service";
import { completeProductSeo } from "@/lib/seo/complete";
import type { SeoReport } from "@/lib/seo/score";
import { getSettings } from "@/lib/settings";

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
      const { webSearch } = await getSettings("autopilot");
      fixed.push(...(await fillGaps(id, { webSearch, maySpend: async () => {} })));
    } catch (e) {
      problem = `Missing details could not be filled: ${(e as Error).message}`;
    }
  }

  const r = await completeProductSeo(id, async () => {
    if (!ai) throw new Error("AI writing is off, so thin or missing texts were not written. Add an AI key in AI Settings.");
  });
  fixed.push(...r.fixed);
  problem = r.problem ?? problem;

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
