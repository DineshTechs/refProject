import "server-only";
import type { Prisma } from "@prisma/client";
import { checkDraftFacts } from "@/lib/ai/autopilot-picks";
import { applyGeneratedContent, generateProductContent } from "@/lib/ai/product-content";
import { deletableAt, gapOf, MAX_CHECKS, MAX_FILLS, needsSeoWork, NO_NAME, notGoodEnough, personMustAct, type Draft, type Try } from "@/lib/autopilot/draft-rules";
import { fillGaps, hasGaps, type FillOutput } from "@/lib/autopilot/gaps";
import { MAX_SEO_TRIES, rested } from "@/lib/autopilot/repair";
import { CHECK_JOB, countTries, FILL_JOB, SEO_JOB, trySeo } from "@/lib/autopilot/seo-tries";
import { db } from "@/lib/db";
import type { ManualDetails } from "@/lib/import/pipeline";
import { deleteProducts, refreshCompleteness, runProductSeo, setProductStatus } from "@/lib/products/service";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import type { SeoReport } from "@/lib/seo/score";
import { getSettings, saveSettings } from "@/lib/settings";

/**
 * Checks drafts, fills what they lack, finishes their SEO and publishes the ones that pass. A draft
 * passes when it has a name, picture, link and category, its SEO score is
 * good, and AI finds that the texts, the known facts and the listing's own
 * name describe the same product. Everything else stays a draft, with a reason.
 * Drafts it could not fix are deleted after a waiting time, when that is on.
 */

const select = { id: true, title: true, status: true, publishedAt: true, missingFields: true, seoScore: true, seoIssues: true } as const;
type Row = Omit<Draft, "issues"> & { id: string; seoIssues: unknown };
const asDraft = (p: Row): Draft => ({ ...p, issues: (p.seoIssues as SeoReport | null)?.issues ?? [] });
const OPEN = { status: { in: ["DRAFT" as const, "REVIEW" as const] } };
const AGAIN = "Autopilot tries once more in a later run.";
const lower = (s: string) => s.trim().toLowerCase();

export type DraftRow = { id: string; title: string; seoScore: number | null; reason: string | null; /** Tries are used up; a person can let Autopilot look again. */ recheck: boolean; /** When it will be deleted. */ deleteAt?: string };
const READY = "It is ready. Publish it yourself, or let Autopilot publish drafts.";

/** Every draft: the ones the next run checks (in that order), the ones that stay, and the ones a person keeps back. */
export async function draftOverview(): Promise<{ next: DraftRow[]; stay: DraftRow[]; held: DraftRow[] }> {
  const [settings, drafts, checks, seo, fills] = await Promise.all([
    getSettings("autopilot"),
    db.product.findMany({ where: OPEN, select, orderBy: { createdAt: "asc" } }),
    countTries(CHECK_JOB),
    countTries(SEO_JOB),
    countTries(FILL_JOB),
  ]);
  const { hold, publishDrafts } = settings;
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
    else if (!publishDrafts && !needsSeoWork(p)) add(out.stay, notGoodEnough(p) ?? READY);
    else if (publishDrafts && (checked >= MAX_CHECKS || lastCheck?.final)) add(out.stay, lastCheck?.error ?? "It did not pass the check.", true);
    else if (needsSeoWork(p) && (seo.get(row.id)?.count ?? 0) >= MAX_SEO_TRIES) add(out.stay, notGoodEnough(p) ?? "Its SEO could not be fixed.", true);
    else if ((publishDrafts && !rested(checks, row.id, now)) || (needsSeoWork(p) && !rested(seo, row.id, now))) add(out.stay, `${(checked && lastCheck?.error) || notGoodEnough(p) || "It did not pass the check."} ${AGAIN}`);
    else add(out.next, null);
  }
  if (settings.fixDrafts && settings.deleteDrafts) await addDeleteDates(drafts, out.stay.filter((d) => d.recheck), settings);
  return out;
}

const TRY: Record<string, Try["kind"]> = { [CHECK_JOB]: "check", [SEO_JOB]: "seo", [FILL_JOB]: "fill" };

async function addDeleteDates(drafts: Row[], failed: DraftRow[], settings: { deleteAfterDays: number; deleteSince: string | null }) {
  if (!failed.length) return;
  const ids = failed.map((d) => d.id);
  const [jobs, edits, used, busy] = await Promise.all([
    db.aIContentJob.findMany({ where: { productId: { in: ids }, kind: { in: Object.keys(TRY) }, status: { not: "CANCELLED" } }, select: { productId: true, kind: true, status: true, error: true, createdAt: true } }),
    db.auditLog.groupBy({ by: ["entityId"], where: { entityType: "Product", entityId: { in: ids } }, _max: { createdAt: true } }),
    // A guide or comparison may be waiting for it.
    db.product.findMany({ where: { id: { in: ids }, OR: [{ guideItems: { some: {} } }, { comparisonItems: { some: {} } }] }, select: { id: true } }),
    db.importJob.findMany({ where: { productId: { in: ids }, status: { in: ["QUEUED", "RUNNING"] } }, select: { productId: true } }),
  ]);
  for (const d of failed) {
    const at = deletableAt(drafts.find((p) => p.id === d.id)!, {
      tries: jobs.filter((j) => j.productId === d.id).map((j) => ({ kind: TRY[j.kind], status: j.status, error: j.error, at: j.createdAt })),
      inUse: used.some((u) => u.id === d.id) || busy.some((b) => b.productId === d.id),
      changed: edits.find((e) => e.entityId === d.id)?._max.createdAt ?? new Date(0),
      since: settings.deleteSince ? new Date(settings.deleteSince) : new Date(),
      days: settings.deleteAfterDays,
    });
    if (at) d.deleteAt = at.toISOString();
  }
}

/** Remembers a deleted draft, so Autopilot does not add the same product again. */
const DELETED_JOB = "autopilot_deleted";
/** Per run, so a wrong setting can never empty the site at once. */
const MAX_DELETES = 20;
export type DeletedDraft = { id: string; asin: string; marketplace: string; title: string; url: string | null; reason: string };

/** Deletes the drafts whose waiting time is over. */
export async function deleteFailedDrafts(adminId: string): Promise<DeletedDraft[]> {
  const settings = await getSettings("autopilot");
  if (!settings.fixDrafts || !settings.deleteDrafts) return [];
  if (!settings.deleteSince) {
    await saveSettings("autopilot", { ...settings, deleteSince: new Date().toISOString() });
    return [];
  }
  const now = new Date();
  const due = (await draftOverview()).stay.filter((d) => d.deleteAt && new Date(d.deleteAt) <= now).slice(0, MAX_DELETES);
  const gone: DeletedDraft[] = [];
  for (const { id, title, reason } of due) {
    // Read again: someone may have published or changed it a moment ago.
    const p = await db.product.findFirst({ where: { id, status: "DRAFT", publishedAt: null }, select: { asin: true, marketplace: true, detailPageUrl: true, affiliateLinks: { select: { url: true }, take: 1 } } });
    if (!p) continue;
    const row: DeletedDraft = { id, asin: p.asin, marketplace: p.marketplace, title, url: p.detailPageUrl ?? p.affiliateLinks[0]?.url ?? null, reason: reason ?? "" };
    await db.aIContentJob.create({ data: { kind: DELETED_JOB, status: "COMPLETED", output: row as unknown as Prisma.InputJsonValue, finishedAt: now } });
    await deleteProducts([id], adminId);
    gone.push(row);
  }
  return gone;
}

/** Store ids of the drafts Autopilot deleted. */
export async function deletedIds(marketplace: string): Promise<Set<string>> {
  const rows = await db.aIContentJob.findMany({ where: { kind: DELETED_JOB }, select: { output: true } });
  return new Set(rows.map((r) => r.output as unknown as DeletedDraft).filter((d) => d.marketplace === marketplace).map((d) => d.asin));
}

/** A failed check that another look at the same draft would not change. */
const isFinal = (output: unknown) => (output as { final?: boolean } | null)?.final === true;

/** The existing drafts for this run, without products that are still being imported. */
export async function draftsForRun(max: number): Promise<string[]> {
  const ids = (await draftOverview()).next.map((d) => d.id);
  const busy = await db.importJob.findMany({ where: { productId: { in: ids }, status: { in: ["QUEUED", "RUNNING"] } }, select: { productId: true } });
  return ids.filter((id) => !busy.some((b) => b.productId === id)).slice(0, max);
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

/** Takes one draft through the check. `added`: this run just imported it and already worked on its SEO. `publish` off: it is only fixed. */
export async function handleDraft(id: string, opts: { adminId: string; added: boolean; publish: boolean; webSearch: boolean; maySpend: () => Promise<void> }): Promise<DraftResult> {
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
  if (!opts.publish) return stays(READY);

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
  myntra: "read from its Myntra page",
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
