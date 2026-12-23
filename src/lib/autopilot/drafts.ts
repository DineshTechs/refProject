import "server-only";
import type { Prisma } from "@prisma/client";
import { checkDraftFacts } from "@/lib/ai/autopilot-picks";
import { applyGeneratedContent, generateProductContent } from "@/lib/ai/product-content";
import { gapOf, MAX_CHECKS, MAX_DRAFTS, MAX_FILLS, needsSeoWork, NO_NAME, notGoodEnough, personMustAct, type Draft } from "@/lib/autopilot/draft-rules";
import { fillGaps, hasGaps, type FillOutput } from "@/lib/autopilot/gaps";
import { MAX_SEO_TRIES, rested } from "@/lib/autopilot/repair";
import { CHECK_JOB, countTries, FILL_JOB, SEO_JOB, trySeo } from "@/lib/autopilot/seo-tries";
import { db } from "@/lib/db";
import type { ManualDetails } from "@/lib/import/pipeline";
import { refreshCompleteness, runProductSeo, setProductStatus } from "@/lib/products/service";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import type { SeoReport } from "@/lib/seo/score";
import { getSettings, saveSettings } from "@/lib/settings";

/**
 * Checks drafts, fills what they lack, finishes their SEO and publishes the ones that pass. A draft
 * passes when it has a name, picture, link and category, its SEO score is
 * good, and AI finds that the texts, the known facts and the listing's own
 * name describe the same product. Everything else stays a draft, with a reason.
 */

const select = { id: true, title: true, status: true, publishedAt: true, missingFields: true, seoScore: true, seoIssues: true } as const;
type Row = Omit<Draft, "issues"> & { id: string; seoIssues: unknown };
const asDraft = (p: Row): Draft => ({ ...p, issues: (p.seoIssues as SeoReport | null)?.issues ?? [] });
const OPEN = { status: { in: ["DRAFT" as const, "REVIEW" as const] } };
const AGAIN = "Autopilot tries once more in a later run.";
const lower = (s: string) => s.trim().toLowerCase();

export type DraftRow = { id: string; title: string; seoScore: number | null; reason: string | null; /** A person can let Autopilot look again. */ recheck: boolean };

/** Every draft: the ones the next run checks (in that order), the ones that stay, and the ones a person keeps back. */
export async function draftOverview(): Promise<{ next: DraftRow[]; stay: DraftRow[]; held: DraftRow[] }> {
  const [{ hold }, drafts, checks, seo, fills] = await Promise.all([
    getSettings("autopilot"),
    db.product.findMany({ where: OPEN, select, orderBy: { createdAt: "asc" } }),
    countTries(CHECK_JOB),
    countTries(SEO_JOB),
    countTries(FILL_JOB),
  ]);
  const [live, results] = await Promise.all([
    db.product.findMany({ where: { status: "PUBLISHED" }, select: { title: true } }),
    db.aIContentJob.findMany({ where: { kind: CHECK_JOB, status: { not: "CANCELLED" }, productId: { in: drafts.map((d) => d.id) } }, orderBy: { createdAt: "asc" }, select: { productId: true, error: true, output: true } }),
  ]);
  const liveTitles = new Set(live.map((p) => lower(p.title)));
  const lastResult = new Map(results.map((r) => [r.productId, { error: r.error, final: isFinal(r.output) }]));
  const now = new Date();
  const out: Awaited<ReturnType<typeof draftOverview>> = { next: [], stay: [], held: [] };
  for (const row of drafts) {
    const p = asDraft(row);
    const add = (list: DraftRow[], reason: string | null, recheck = false) => list.push({ id: row.id, title: p.title, seoScore: p.seoScore, reason, recheck });
    const held = hold.includes(row.id);
    const act = personMustAct(p, { held, titleIsLive: liveTitles.has(lower(p.title)) });
    const gap = gapOf(p);
    const checked = checks.get(row.id)?.count ?? 0;
    const lastCheck = lastResult.get(row.id);
    if (held) add(out.held, null);
    else if (act) add(out.stay, act);
    else if (gap && (fills.get(row.id)?.count ?? 0) >= MAX_FILLS) add(out.stay, gap, true);
    else if (gap && !rested(fills, row.id, now)) add(out.stay, `${gap} ${AGAIN}`);
    else if (gap) add(out.next, null);
    else if (checked >= MAX_CHECKS || lastCheck?.final) add(out.stay, lastCheck?.error ?? "It did not pass the check.", true);
    else if (needsSeoWork(p) && (seo.get(row.id)?.count ?? 0) >= MAX_SEO_TRIES) add(out.stay, notGoodEnough(p) ?? "Its SEO could not be fixed.", true);
    else if (!rested(checks, row.id, now) || (needsSeoWork(p) && !rested(seo, row.id, now))) add(out.stay, `${(checked && lastCheck?.error) || notGoodEnough(p) || "It did not pass the check."} ${AGAIN}`);
    else add(out.next, null);
  }
  return out;
}

/** A failed check that another look at the same draft would not change. */
const isFinal = (output: unknown) => (output as { final?: boolean } | null)?.final === true;

/** The existing drafts for this run, without products that are still being imported. */
export async function draftsForRun(): Promise<string[]> {
  const ids = (await draftOverview()).next.map((d) => d.id);
  const busy = await db.importJob.findMany({ where: { productId: { in: ids }, status: { in: ["QUEUED", "RUNNING"] } }, select: { productId: true } });
  return ids.filter((id) => !busy.some((b) => b.productId === id)).slice(0, MAX_DRAFTS);
}

export type DraftResult = { id: string; title: string; published: boolean; reason: string | null; fixed: string[] };

/** What stands in the way that only a person can solve, read fresh. */
async function blocked(id: string, added: boolean) {
  const row = await db.product.findUniqueOrThrow({ where: { id }, select });
  const p = asDraft(row);
  const [{ hold }, twin] = await Promise.all([
    getSettings("autopilot"),
    db.product.findFirst({ where: { status: "PUBLISHED", id: { not: id }, title: { equals: p.title.trim(), mode: "insensitive" } }, select: { id: true } }),
  ]);
  const gone = p.status !== "DRAFT" && p.status !== "REVIEW" ? "It is no longer a draft." : null;
  return { p, reason: gone ?? personMustAct(p, { held: hold.includes(id), titleIsLive: !!twin, added }) };
}

/** Takes one draft through the check. `added`: this run just imported it and already worked on its SEO. */
export async function handleDraft(id: string, opts: { adminId: string; added: boolean; webSearch: boolean; maySpend: () => Promise<void> }): Promise<DraftResult> {
  await refreshCompleteness(id);
  await runProductSeo(id);
  const first = await blocked(id, opts.added);
  const { title } = first.p;
  let p = first.p;
  const fixed: string[] = [];
  const stays = (reason: string): DraftResult => ({ id, title, published: false, reason, fixed });
  if (first.reason) return stays(first.reason);

  const now = new Date();
  if (await hasGaps(id)) {
    const fills = await countTries(FILL_JOB);
    if ((fills.get(id)?.count ?? 0) < MAX_FILLS && rested(fills, id, now)) {
      fixed.push(...(await fillGaps(id, opts)));
      await runProductSeo(id);
      const again = await blocked(id, opts.added);
      p = again.p;
      if (again.reason) return stays(again.reason);
    }
  }
  // Without a name there is nothing to write about.
  if (!NO_NAME.test(p.title) && needsSeoWork(p)) {
    const tries = await countTries(SEO_JOB);
    if ((tries.get(id)?.count ?? 0) < MAX_SEO_TRIES && rested(tries, id, now)) {
      await opts.maySpend();
      fixed.push(...(await trySeo(id, opts.maySpend)).fixed);
      p = (await blocked(id, opts.added)).p;
    }
  }
  const weak = gapOf(p) ?? notGoodEnough(p);
  if (weak) return stays(weak);

  const checks = await countTries(CHECK_JOB);
  const last = await db.aIContentJob.findFirst({ where: { kind: CHECK_JOB, productId: id, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, select: { error: true, output: true } });
  if (isFinal(last?.output) || (checks.get(id)?.count ?? 0) >= MAX_CHECKS || !rested(checks, id, now)) return stays(last?.error ?? "It did not pass the check before.");
  await opts.maySpend();
  // Counted before the check starts, for the same reason as in trySeo.
  const row = await db.aIContentJob.create({ data: { kind: CHECK_JOB, status: "RUNNING", productId: id, error: "The check did not finish." } });
  const output: { wrong?: boolean; final?: boolean; before?: unknown } = {};
  const finish = (error: string | null) =>
    db.aIContentJob.updateMany({ where: { id: row.id }, data: { status: error ? "FAILED" : "COMPLETED", error, output: output as Prisma.InputJsonValue, finishedAt: new Date() } });
  let problem: string | null;
  try {
    // The same texts would fail again, so the second look comes after writing them anew from the facts.
    if ((last?.output as typeof output | null)?.wrong) {
      output.before = await rewrite(id);
      fixed.push("Texts written again");
      await refreshCompleteness(id);
      p = (await blocked(id, opts.added)).p;
    }
    problem = await factProblem(id);
    if (problem) {
      output.wrong = true;
      // Texts a person wrote are never written over because AI doubts them.
      const { contentGeneratedAt } = await db.product.findUniqueOrThrow({ where: { id }, select: { contentGeneratedAt: true } });
      output.final = !contentGeneratedAt;
    }
    problem ??= gapOf(p) ?? notGoodEnough(p);
  } catch (e) {
    problem = `It could not be checked: ${(e as Error).message}`;
  }
  // Someone may have changed or kept back the draft while AI was reading it.
  problem ??= (await blocked(id, opts.added)).reason;
  if (!problem) {
    const [r] = await setProductStatus([id], "PUBLISHED", opts.adminId);
    if (!r.ok) problem = r.reason ?? "It could not be published.";
  }
  await finish(problem);
  return problem ? stays(problem) : { id, title, published: true, reason: null, fixed };
}

/** Writes the page's texts anew from the known facts. Returns the old ones, which are kept with the check. */
async function rewrite(id: string) {
  const before = await db.product.findUniqueOrThrow({ where: { id }, select: { shortDescription: true, overview: true, highlights: true, pros: true, cons: true, faqs: true } });
  const { values } = await generateProductContent(id, ["shortDescription", "overview", "highlights", "prosCons", "faqs", "seo"]);
  await applyGeneratedContent(id, values);
  await applySeoFixes(id);
  return before;
}

const SOURCE: Record<string, string> = {
  amazon: "read from its Amazon page",
  flipkart: "read from its Flipkart page",
  web: "found by a web search for this name, so they may belong to another model",
  title: "taken from the listing's name only",
};

async function factProblem(id: string): Promise<string | null> {
  const [p, job, fill] = await Promise.all([
    db.product.findUniqueOrThrow({
      where: { id },
      select: { title: true, sourceTitle: true, brand: true, dataSource: true, sourceFeatures: true, shortDescription: true, overview: true, highlights: true, pros: true, cons: true, faqs: true, primaryCategory: { select: { name: true } }, specifications: { select: { name: true, value: true }, take: 40 } },
    }),
    db.importJob.findFirst({ where: { productId: id }, orderBy: { createdAt: "desc" }, select: { manualData: true } }),
    db.aIContentJob.findFirst({ where: { productId: id, kind: FILL_JOB, status: { not: "RUNNING" } }, orderBy: { createdAt: "desc" }, select: { output: true } }),
  ]);
  const manual = job?.manualData as ManualDetails | null | undefined;
  const filled = (fill?.output ?? {}) as FillOutput;
  const source = filled.source ?? manual?.auto?.source ?? "";
  return checkDraftFacts({
    listing: filled.listing ?? p.sourceTitle ?? manual?.title ?? p.title,
    source: p.dataSource === "CREATORS_API" ? "from the official Amazon API" : (SOURCE[source] ?? "entered by an editor"),
    facts: [...(p.brand ? [`Brand: ${p.brand}`] : []), ...p.sourceFeatures, ...p.specifications.map((s) => `${s.name}: ${s.value}`)],
    category: p.primaryCategory?.name ?? "",
    page: { title: p.title, shortDescription: p.shortDescription, overview: p.overview, highlights: p.highlights, pros: p.pros, cons: p.cons, faqs: p.faqs },
  });
}

// ---------------------------------------------------------------- what a person can do

/** Keeps a draft back from Autopilot, or gives it free again. */
export async function holdDraft(id: string, hold: boolean) {
  const settings = await getSettings("autopilot");
  const others = settings.hold.filter((x) => x !== id);
  await saveSettings("autopilot", { ...settings, hold: hold ? [...others, id].slice(-5000) : others });
}

/** Gives a draft its tries back, after a person changed it. */
export async function recheckDraft(id: string) {
  await db.aIContentJob.updateMany({ where: { productId: id, kind: { in: [CHECK_JOB, SEO_JOB, FILL_JOB] }, status: { not: "RUNNING" } }, data: { status: "CANCELLED" } });
}
