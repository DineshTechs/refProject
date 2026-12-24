import "server-only";
import type { AIContentJob, Prisma } from "@prisma/client";
import { ideasFromInterests } from "@/lib/ai/audience-ideas";
import { chooseProducts, findOnWeb } from "@/lib/ai/autopilot-picks";
import { AIError, aiConfigured } from "@/lib/ai/client";
import { suggestTrendIdeas } from "@/lib/ai/trend-ideas";
import { istStarts, sumGroups, usageGroups } from "@/lib/ai/usage-report";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { audit } from "@/lib/audit";
import { getAudienceInterests } from "@/lib/audience/interests";
import { effectivePermissions } from "@/lib/auth/permissions";
import { BAD_SEO, isBad, MAX_REPAIRS, MAX_SEO_TRIES, rested, pickRepairs, triesUsedUp } from "@/lib/autopilot/repair";
import { deletedIds, deleteFailedDrafts, draftOverview, draftsForRun, handleDraft, type DeletedDraft, type DraftResult, type DraftRow } from "@/lib/autopilot/drafts";
import { MAX_FILLS } from "@/lib/autopilot/draft-rules";
import { fillGaps, hasGaps } from "@/lib/autopilot/gaps";
import { countTries, FILL_JOB, SEO_JOB, trySeo } from "@/lib/autopilot/seo-tries";
import { lastSlot, nextSlot, planSearches, type PlannedSearch } from "@/lib/autopilot/plan";
import { db } from "@/lib/db";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import type { StageState } from "@/lib/import/stages";
import { runProductSeo } from "@/lib/products/service";
import { rateLimit } from "@/lib/rate-limit";
import type { ListItem } from "@/lib/scraper/amazon-list";
import { FindLimitError, findProducts, importFoundProducts, onSite } from "@/lib/scraper/find-products";
import { STORES, type Store } from "@/lib/scraper/stores";
import type { SeoReport } from "@/lib/seo/score";
import { getSettings, saveSettings, settingSchemas, type Settings } from "@/lib/settings";
import { appButton, esc, sendMessage, siteBase } from "@/lib/telegram/api";
import { reportWhenDone } from "@/lib/telegram/notify";

/**
 * Autopilot has two parts, each with its own switch, schedule and runs. Each
 * run is an AIContentJob that the background worker takes through its steps,
 * saving its state after each one. One run works at a time.
 *
 * New products: plan the searches, look in the stores (or on the web when they
 * block the server), let AI choose, queue the imports, wait for them, finish
 * the SEO of every added product, and check and publish them.
 *
 * Fix drafts: delete drafts that could not be fixed (drafts.ts), improve a few
 * live products whose SEO is bad (limits in repair.ts), and check drafts and
 * publish the ones that pass.
 *
 * Everything is imported as a draft: only the check in drafts.ts publishes.
 */

export const RUN_JOB = "autopilot_run";
export const FIX_JOB = "autopilot_drafts";
export type Part = "new" | "fix";
const KIND: Record<Part, string> = { new: RUN_JOB, fix: FIX_JOB };
const ANY_RUN = { kind: { in: [RUN_JOB, FIX_JOB] } };
const schedules = (s: Settings<"autopilot">) => ({
  fix: { on: s.fixDrafts, since: s.fixSince, everyHours: s.fixEveryHours, hour: s.fixHour },
  new: { on: s.enabled, since: s.since, everyHours: s.everyHours, hour: s.hour },
});
const OPEN = ["QUEUED", "RUNNING"] as const;
const WAIT_SECONDS = 15;
const MAX_WAIT_MS = 3 * 60 * 60_000;
const STALE_LOCK_MS = 20 * 60_000;
const DAY_SECONDS = 86_400;
/** Products AI chooses from. */
const MAX_FOUND = 60;
/** Paid searches for products per run. */
const MAX_WEB_SEARCHES = 2;

export class AutopilotError extends Error {}
/** Put the run back in the queue; not a failure. */
class LaterError extends Error {
  constructor(public seconds: number) {
    super("later");
  }
}
/** The run was stopped while it worked. */
class GoneError extends Error {}

type Step = "clean" | "repair" | "drafts" | "plan" | "find" | "web" | "blocked" | "choose" | "import" | "wait" | "seo" | "publish" | "done";
type Found = { item: ListItem; words: string };

type RunState = {
  /** The settings when the run started, so a change does not affect a run halfway. */
  settings: Settings<"autopilot">;
  manual: boolean;
  turn: number;
  step: Step;
  searches: PlannedSearch[];
  /** The next search to do. */
  at: number;
  found: Found[];
  existing: number;
  /** Stores that did not answer in this run, with the first page they refused. */
  blocked: { store: Store; url: string; error: string; words: string }[];
  /** Searches no store answered. */
  unanswered: string[];
  picks: Found[];
  jobIds: string[];
  waitingSince?: number;
  /** Products already on the site to improve, and what came of it. */
  repairs?: { id: string; title: string; before: number; after?: number; fixed: string[]; problem: string | null; done: boolean }[];
  /** SEO work done, by product id. Missing in runs from before Dec 23, 2026. */
  seo?: Record<string, { fixed: string[]; problem: string | null }>;
  /** Drafts that could not be fixed and were deleted. */
  deleted?: DeletedDraft[];
  /** Drafts on the site before this run, still to be checked. */
  drafts?: string[];
  /** What came of every draft that was checked, the added products included. */
  checked?: DraftResult[];
  notes: string[];
};

const asJson = (v: unknown) => v as Prisma.InputJsonValue;

// ---------------------------------------------------------------- settings and starting

export async function saveAutopilot(input: Omit<Settings<"autopilot">, "adminId" | "since" | "fixSince" | "deleteSince" | "hold">, adminId: string) {
  const old = await getSettings("autopilot");
  const now = new Date().toISOString();
  const sameNew = old.enabled && old.everyHours === input.everyHours && old.hour === input.hour;
  const sameFix = old.fixDrafts && old.fixEveryHours === input.fixEveryHours && old.fixHour === input.fixHour;
  // Switching deletion on, or shortening the wait, starts the days anew.
  const sameDelete = old.fixDrafts && old.deleteDrafts && input.deleteAfterDays >= old.deleteAfterDays;
  await saveSettings("autopilot", { ...input, hold: old.hold, adminId, since: sameNew ? old.since : now, fixSince: sameFix ? old.fixSince : now, deleteSince: (sameDelete && old.deleteSince) || now });
  if (old.enabled && !input.enabled) await stopRun(["new"]);
  if (old.fixDrafts && !input.fixDrafts) await stopRun(["fix"]);
  const { enabled, everyHours, perRun, publishNew, fixDrafts, fixEveryHours, publishDrafts, deleteDrafts, deleteAfterDays } = input;
  await audit({ adminId, action: enabled || fixDrafts ? "autopilot.save" : "autopilot.off", details: { enabled, everyHours, perRun, publishNew, fixDrafts, fixEveryHours, publishDrafts, deleteDrafts, deleteAfterDays } });
}

/** Stops the current run. Imports it already queued are finished. */
export async function stopRun(parts: Part[] = ["new", "fix"]) {
  await db.aIContentJob.updateMany({ where: { kind: { in: parts.map((p) => KIND[p]) }, status: { in: [...OPEN, "PARTIAL"] } }, data: { status: "CANCELLED", finishedAt: new Date(), lockedAt: null } });
}

async function startRun(part: Part, settings: Settings<"autopilot">, manual: boolean): Promise<boolean> {
  if (await db.aIContentJob.count({ where: { ...ANY_RUN, status: { in: [...OPEN] } } })) return false;
  // A run still waiting for a store page is replaced by the new one.
  await db.aIContentJob.updateMany({ where: { kind: KIND[part], status: "PARTIAL" }, data: { status: "CANCELLED", finishedAt: new Date() } });
  const turn = await db.aIContentJob.count({ where: { kind: KIND[part] } });
  const state: RunState = { settings, manual, turn, step: part === "fix" ? "clean" : "plan", searches: [], at: 0, found: [], existing: 0, blocked: [], unanswered: [], picks: [], jobIds: [], notes: [] };
  await db.aIContentJob.create({ data: { kind: KIND[part], output: asJson(state) } });
  return true;
}

export async function runNow(part: Part, adminId: string) {
  const settings = await getSettings("autopilot");
  if (!(await rateLimit("autopilot:manual", 1, 5)).ok || !(await startRun(part, { ...settings, adminId }, true))) throw new AutopilotError("A run is already going.");
  await audit({ adminId, action: "autopilot.run", details: { part } });
}

/** Starts the planned run when its time has come. A time missed while the site was asleep is made up for once. When both parts are due, the second starts after the first. */
async function startDueRun() {
  const settings = await getSettings("autopilot");
  const plans = schedules(settings);
  for (const part of ["fix", "new"] as const) {
    const slot = plans[part].on ? lastSlot(plans[part], new Date()) : null;
    if (!slot || (await db.aIContentJob.count({ where: { kind: KIND[part], createdAt: { gte: slot } } }))) continue;
    if (await db.aIContentJob.count({ where: { ...ANY_RUN, status: { in: [...OPEN] } } })) return;
    // Two copies of the server can get here together; only one starts the run.
    if ((await rateLimit(`autopilot:slot:${part}:${slot.getTime()}`, 1, DAY_SECONDS)).ok) await startRun(part, settings, false);
  }
}

/** Continues a run that every store refused, with the products of a copied store page. */
export async function continueWithPage(id: string, items: ListItem[]) {
  const job = await db.aIContentJob.findUnique({ where: { id } });
  const s = job?.output as unknown as RunState | undefined;
  if (job?.kind !== RUN_JOB || job.status !== "PARTIAL" || !s?.blocked.length) throw new AutopilotError("This run is no longer waiting for a store page.");
  const { store, words } = s.blocked[0];
  const fresh = await notOnSite(items, store);
  if (!fresh.length) throw new AutopilotError("Nothing new on that page: its products are already on the site, or were drafts Autopilot deleted.");
  const next: RunState = { ...s, step: "choose", found: fresh.slice(0, MAX_FOUND).map((item) => ({ item, words })) };
  await db.aIContentJob.updateMany({ where: { id, status: "PARTIAL" }, data: { status: "QUEUED", runAfter: new Date(), finishedAt: null, output: asJson(next) } });
}

// ---------------------------------------------------------------- what the admin page shows

const STEP_LABEL: Record<Step, string> = {
  clean: "Looking for drafts to delete",
  repair: "Improving SEO of existing products",
  drafts: "Checking drafts",
  plan: "Planning",
  find: "Looking in the stores",
  web: "Searching the web",
  blocked: "Needs a store page",
  choose: "Choosing products",
  import: "Adding products",
  wait: "Collecting details and writing",
  seo: "Fixing the SEO",
  publish: "Checking and publishing",
  done: "Finished",
};

/** The site's estimated AI cost this month, in US dollars. */
async function spentThisMonth() {
  const now = new Date();
  const [groups, { prices }] = await Promise.all([usageGroups({ from: istStarts(now).month, to: now }), getSettings("aiUsage")]);
  return sumGroups(groups, prices).cost;
}

/** Products whose SEO is still bad after the last try. */
async function needsPerson() {
  const tries = await countTries(SEO_JOB);
  const ids = [...tries.keys()].filter((id) => triesUsedUp(tries, id));
  const products = await db.product.findMany({
    // Drafts have their own list, with more reasons.
    where: { status: "PUBLISHED", id: { in: ids }, seoScore: { lt: BAD_SEO } },
    orderBy: { seoScore: "asc" },
    take: 50,
    select: { id: true, title: true, status: true, seoScore: true, seoIssues: true },
  });
  const weight = { error: 0, warning: 1, info: 2 };
  return products.map(({ seoIssues, ...p }) => ({
    ...p,
    status: p.status as string,
    issues: ((seoIssues as SeoReport | null)?.issues ?? []).toSorted((a, b) => weight[a.severity] - weight[b.severity]).slice(0, 3).map((i) => i.message),
  }));
}

export async function autopilotStatus() {
  const [settings, spent, needsYou, drafts, rows] = await Promise.all([
    getSettings("autopilot"),
    spentThisMonth(),
    needsPerson(),
    draftOverview(),
    db.aIContentJob.findMany({ where: ANY_RUN, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const runs = rows.map((row) => ({ row, s: row.output as unknown as RunState }));
  const imports = await db.importJob.findMany({
    where: { id: { in: runs.flatMap((r) => r.s.jobIds) } },
    select: { id: true, status: true, error: true, input: true, stages: true, product: { select: { id: true, title: true, status: true, seoScore: true, seoIssues: true } } },
  });
  const plans = schedules(settings);
  const next = (part: Part) => (plans[part].on ? nextSlot(plans[part], new Date()).toISOString() : null);
  return {
    nextRun: { new: next("new"), fix: next("fix") },
    spent,
    needsYou,
    drafts: Object.fromEntries(Object.entries(drafts).map(([k, list]) => [k, { count: list.length, rows: list.slice(0, 50) }])) as Record<keyof typeof drafts, { count: number; rows: DraftRow[] }>,
    runs: runs.map(({ row, s }) => ({
      id: row.id,
      part: (row.kind === FIX_JOB ? "fix" : "new") as Part,
      deleted: s.deleted ?? [],
      at: row.createdAt.toISOString(),
      manual: s.manual,
      status: row.status as string,
      step: STEP_LABEL[s.step],
      error: row.error,
      notes: s.notes,
      searches: s.searches.map((x) => x.words),
      checked: s.checked ?? [],
      repairs: (s.repairs ?? []).filter((r) => r.done),
      blocked: row.status === "PARTIAL" && s.blocked[0] ? s.blocked[0] : null,
      products: s.jobIds.flatMap((id) => {
        const j = imports.find((x) => x.id === id);
        if (!j) return [];
        const p = j.product;
        const done = p && s.seo?.[p.id];
        // What the import itself fixed is in its log.
        const log = ((j.stages ?? []) as unknown as StageState[]).find((x) => x.key === "seo")?.message?.split("Fixed: ")[1]?.split("; ") ?? [];
        const open = ((p?.seoIssues as SeoReport | null)?.issues ?? []).filter((i) => i.severity !== "info").map((i) => i.message);
        return [
          {
            jobId: id,
            status: j.status as string,
            error: j.error,
            title: p?.title ?? j.input,
            product: p && { id: p.id, status: p.status as string, seoScore: p.seoScore },
            seo: done ? { fixed: [...new Set([...log, ...done.fixed])], open, problem: done.problem } : null,
          },
        ];
      }),
    })),
  };
}
export type AutopilotStatus = Awaited<ReturnType<typeof autopilotStatus>>;

// ---------------------------------------------------------------- the steps

/** Saves progress. Throws when the run was stopped meanwhile. */
async function save(job: AIContentJob, state: RunState, data: Prisma.AIContentJobUpdateManyMutationInput = {}) {
  const { count } = await db.aIContentJob.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { output: asJson(state), lockedAt: new Date(), ...data } });
  if (!count) throw new GoneError();
}

/** Called before every step that costs money. */
async function checkSpending(s: RunState) {
  const spent = await spentThisMonth();
  if (spent >= s.settings.monthlyLimit) throw new AutopilotError(`The site's AI cost this month ($${spent.toFixed(2)}) has reached your Autopilot limit of $${s.settings.monthlyLimit}. Raise the limit, or wait for next month.`);
}

async function notOnSite(items: ListItem[], store: Store): Promise<ListItem[]> {
  const marketplace = store === "flipkart" ? FLIPKART_MARKETPLACE : getMarketplace((await getSettings("amazon")).marketplace).code;
  const [known, deleted] = await Promise.all([onSite(marketplace, items.map((i) => i.asin)), deletedIds(marketplace)]);
  return items.filter((i) => !known.has(i.asin) && !deleted.has(i.asin));
}

const addFound = (s: RunState, items: ListItem[], words: string) => {
  for (const item of items) if (s.found.length < MAX_FOUND && !s.found.some((f) => f.item.asin === item.asin)) s.found.push({ item, words });
};

/** Newest products of the site, so AI does not add the same model again under another listing. */
const siteTitles = async (take: number) => (await db.product.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { createdAt: "desc" }, take, select: { title: true } })).map((p) => p.title);

const notArchived = { status: { not: "ARCHIVED" as const } };

/** Deletes the drafts whose waiting time is over. Needs no AI, so the cost limit does not hold it up. */
async function clean(s: RunState) {
  await checkAdmin(s);
  s.deleted = await deleteFailedDrafts(s.settings.adminId);
  s.step = "repair";
}

/** Improves one live product per call. */
async function repair(s: RunState) {
  if (!s.repairs) {
    await checkOwner(s);
    s.repairs = [];
    if (s.settings.repairSeo) {
      const unscored = await db.product.findMany({ where: { ...notArchived, seoScore: null }, select: { id: true }, take: 200 });
      for (const { id } of unscored) await runProductSeo(id);
      // Drafts have their own step.
      const bad = await db.product.findMany({ where: { status: "PUBLISHED", seoScore: { lt: BAD_SEO } }, select: { id: true, title: true, status: true, seoScore: true } });
      s.repairs = pickRepairs(bad, await countTries(SEO_JOB), new Date()).map((p) => ({ id: p.id, title: p.title, before: p.seoScore!, fixed: [], problem: null, done: false }));
      // A live product without a category is missing from its category page, whatever its score.
      const fills = await countTries(FILL_JOB);
      const loose = await db.product.findMany({ where: { status: "PUBLISHED", primaryCategoryId: null, id: { notIn: s.repairs.map((r) => r.id) } }, select: { id: true, title: true, seoScore: true } });
      s.repairs.push(
        ...loose
          .filter((p) => (fills.get(p.id)?.count ?? 0) < MAX_FILLS && rested(fills, p.id, new Date()))
          .slice(0, MAX_REPAIRS)
          .map((p) => ({ id: p.id, title: p.title, before: p.seoScore ?? 0, fixed: [], problem: null, done: false })),
      );
    }
  }
  const next = s.repairs.find((r) => !r.done);
  if (!next) {
    s.step = "drafts";
    return;
  }
  await checkSpending(s);
  next.done = true;
  try {
    const maySpend = () => checkSpending(s);
    const fills = await countTries(FILL_JOB);
    const filled = (fills.get(next.id)?.count ?? 0) < MAX_FILLS && rested(fills, next.id, new Date()) && (await hasGaps(next.id)) ? await fillGaps(next.id, { webSearch: s.settings.webSearch, maySpend }) : [];
    const seo = isBad(next.before) ? await trySeo(next.id, maySpend) : { fixed: [], problem: null };
    if (!isBad(next.before)) await runProductSeo(next.id);
    const { problem } = seo;
    const fixed = [...filled, ...seo.fixed];
    const { seoScore } = await db.product.findUniqueOrThrow({ where: { id: next.id }, select: { seoScore: true } });
    Object.assign(next, { fixed, problem, after: seoScore ?? undefined });
  } catch (e) {
    // Deleted meanwhile, for example.
    next.problem = (e as Error).message;
  }
}

/** Checks one draft and publishes it when it passes. One that cannot be checked is noted and never stops the run, except for the cost limit. */
async function checkOne(s: RunState, id: string, added: boolean) {
  const publish = added || s.settings.publishDrafts;
  s.checked ??= [];
  try {
    s.checked.push(await handleDraft(id, { adminId: s.settings.adminId, added, publish, webSearch: s.settings.webSearch, maySpend: () => checkSpending(s) }));
  } catch (e) {
    if (e instanceof AutopilotError) throw e;
    console.error(`[autopilot] draft ${id}`, e);
    s.checked.push({ id, title: "A draft", published: false, reason: (e as Error).message, fixed: [] });
  }
}

/** One draft that was already on the site per call. */
async function drafts(s: RunState) {
  s.drafts ??= await draftsForRun(s.settings.draftsPerRun);
  const id = s.drafts[0];
  if (!id) {
    s.step = "done";
    return;
  }
  await checkOne(s, id, false);
  s.drafts = s.drafts.slice(1);
}

/** One product this run added per call. */
async function publishAdded(s: RunState) {
  const next = s.settings.publishNew ? Object.keys(s.seo ?? {}).find((id) => !s.checked?.some((c) => c.id === id)) : undefined;
  if (next) await checkOne(s, next, true);
  else s.step = "done";
}

/** Autopilot works in someone's name, and only while that person may add products. */
async function checkAdmin(s: RunState) {
  const { adminId } = s.settings;
  const admin = await db.admin.findUnique({ where: { id: adminId }, select: { isActive: true, role: true, permissions: true } });
  if (!admin?.isActive || !effectivePermissions(admin.role, admin.permissions).includes("products")) {
    throw new AutopilotError("The person who set up Autopilot can no longer add products. Someone else has to save its settings.");
  }
}

async function checkOwner(s: RunState) {
  await checkAdmin(s);
  if (!(await aiConfigured())) throw new AutopilotError("Add an AI key in AI Settings first.");
  await checkSpending(s);
}

async function plan(s: RunState) {
  const { keywords, trends, season, audience } = s.settings;
  await checkOwner(s);
  // One source without ideas is no reason to skip the others.
  const ideas = async (on: boolean, label: string, get: () => Promise<string[]>) => {
    if (!on) return [];
    try {
      return await get();
    } catch (e) {
      s.notes.push(`${label}: ${(e as Error).message}`);
      return [];
    }
  };
  const fromSeason = await ideas(season, "Seasonal ideas", async () => {
    const categories = await db.category.findMany({ where: { isActive: true }, select: { name: true }, take: 60 });
    return suggestTrendIdeas(categories.map((c) => c.name));
  });
  const fromAudience = await ideas(audience, "Audience interest", async () => {
    const { enough, needed, actions, signals } = await getAudienceInterests();
    if (!enough) throw new Error(`not enough visitor activity yet (${actions.total} of ${needed}).`);
    return (await ideasFromInterests(signals)).map((i) => i.keyword);
  });
  s.searches = planSearches({ keywords, trends, season: fromSeason, audience: fromAudience }, s.turn);
  if (!s.searches.length) throw new AutopilotError("There was nothing to search for. Add keywords, or switch on trends.");
  s.step = "find";
}

/** One search in one store; the other store is asked when the first does not answer. */
async function find(s: RunState) {
  const search = s.searches[s.at];
  if (!search) {
    const short = s.found.length < s.settings.perRun && s.unanswered.length;
    s.step = short ? "web" : "choose";
    return;
  }
  const { stores, adminId, perRun } = s.settings;
  const order = stores.map((_, i) => stores[(s.at + s.turn + i) % stores.length]);
  const limit = Math.max(5, Math.ceil((perRun * 3) / s.searches.length));
  let answered = false;
  for (const store of order) {
    if (s.blocked.some((b) => b.store === store)) continue;
    let r;
    try {
      r = await findProducts(search.queries[store], limit, adminId);
    } catch (e) {
      if (e instanceof FindLimitError) throw new LaterError(60);
      throw e;
    }
    if (r.items) {
      s.existing += r.existing;
      addFound(s, await notOnSite(r.items, store), search.words);
      answered = true;
      break;
    }
    s.blocked.push({ store, url: r.url, error: r.error, words: search.words });
    s.notes.push(`${STORES[store].label} did not answer: ${r.error}`);
  }
  if (!answered) s.unanswered.push(search.words);
  s.at++;
}

async function web(s: RunState) {
  const available = await webResearchAvailable();
  if (s.settings.webSearch && available) {
    const have = await siteTitles(40);
    for (const words of s.unanswered.slice(0, MAX_WEB_SEARCHES)) {
      await checkSpending(s);
      try {
        const items = await findOnWeb(words, have);
        for (const store of s.settings.stores) addFound(s, await notOnSite(items.filter((i) => (i.url ? "flipkart" : "amazon") === store), store), words);
      } catch (e) {
        s.notes.push(`Web search for "${words}" failed: ${(e as Error).message}`);
      }
      if (s.found.length >= s.settings.perRun * 2) break;
    }
    s.notes.push(s.found.length ? `The web search was used to find products.` : "The web search found no new products with a store link.");
  } else {
    s.notes.push(s.settings.webSearch ? "The web was not searched, because that needs a Claude or OpenAI key." : "The web was not searched, because that is switched off.");
  }
  s.step = s.found.length ? "choose" : "blocked";
}

async function choose(s: RunState) {
  if (!s.found.length) {
    s.notes.push(s.existing ? `Nothing new: all ${s.existing} products found are already on the site.` : "No products were found.");
    s.step = "done";
    return;
  }
  await checkSpending(s);
  const chosen = await chooseProducts(s.found.map((f) => ({ title: f.item.title, words: f.words })), { count: s.settings.perRun, have: await siteTitles(100) });
  s.picks = chosen.map((i) => s.found[i]);
  if (!s.picks.length) s.notes.push(`None of the ${s.found.length} products found were a good fit.`);
  s.step = s.picks.length ? "import" : "done";
}

async function importPicks(s: RunState) {
  const { webSearch, adminId } = s.settings;
  const results = await importFoundProducts(s.picks.map((p) => p.item) as Parameters<typeof importFoundProducts>[0], {
    mode: "DRAFT",
    research: webSearch && (await webResearchAvailable()),
    adminId,
  });
  for (const r of results) if (r.error) s.notes.push(`${r.input}: ${r.error}`);
  s.jobIds = [...new Set(results.flatMap((r) => (r.jobId ? [r.jobId] : [])))];
  s.waitingSince = Date.now();
  s.step = "wait";
}

async function wait(s: RunState) {
  const busy = await db.importJob.count({ where: { id: { in: s.jobIds }, status: { in: [...OPEN] } } });
  if (busy && Date.now() - (s.waitingSince ?? 0) < MAX_WAIT_MS) throw new LaterError(WAIT_SECONDS);
  s.step = "seo";
}

/** Finishes the SEO of one added product per call. A product it cannot help is noted and never stops the run. */
async function seo(s: RunState) {
  s.seo ??= {};
  const jobs = await db.importJob.findMany({ where: { id: { in: s.jobIds }, status: { in: ["COMPLETED", "PARTIAL"] }, productId: { not: null } }, select: { productId: true } });
  const next = jobs.find((j) => !s.seo![j.productId!]);
  if (!next) {
    s.step = "publish";
    return;
  }
  const id = next.productId!;
  try {
    s.seo[id] = await trySeo(id, () => checkSpending(s));
  } catch (e) {
    // Deleted meanwhile, for example.
    s.seo[id] = { fixed: [], problem: (e as Error).message };
  }
}

/** The Telegram chat of the person Autopilot works for, when they linked one and want messages. */
async function chatOf(s: RunState): Promise<number | null> {
  if (!s.settings.telegram) return null;
  const admin = await db.admin.findUnique({ where: { id: s.settings.adminId }, select: { telegramId: true, isActive: true } });
  return admin?.isActive && admin.telegramId ? Number(admin.telegramId) : null;
}

/** Tells the person that a run could not go on. Never throws. */
async function tell(s: RunState, text: string) {
  try {
    const chat = await chatOf(s);
    if (!chat) return;
    const button = appButton(await siteBase(), "Open Autopilot", "/admin/autopilot");
    await sendMessage(chat, `🚀 <b>Autopilot</b>\n${esc(text.slice(0, 1000))}`, button.length ? [button] : undefined);
  } catch (e) {
    console.error("[autopilot] could not send a Telegram message", (e as Error).message);
  }
}

async function runJob(job: AIContentJob, s: RunState) {
  while (true) {
    switch (s.step) {
      case "clean":
        await clean(s);
        break;
      case "repair":
        await repair(s);
        break;
      case "drafts":
        await drafts(s);
        break;
      case "plan":
        await plan(s);
        break;
      case "find":
        await find(s);
        break;
      case "web":
        await web(s);
        break;
      case "blocked":
        await save(job, s, { status: "PARTIAL", lockedAt: null });
        return tell(s, `The stores blocked the server, so this run found no products. Open Autopilot and paste one ${STORES[s.blocked[0].store].label} page to let it go on.`);
      case "choose":
        await choose(s);
        break;
      case "import":
        await importPicks(s);
        break;
      case "wait":
        await wait(s);
        break;
      case "seo":
        await seo(s);
        break;
      case "publish":
        await publishAdded(s);
        break;
      case "done": {
        await save(job, s, { status: "COMPLETED", error: null, finishedAt: new Date(), lockedAt: null });
        // Sent last, so the message shows the final SEO scores.
        const gaveUp = (await needsPerson()).filter((p) => s.repairs?.some((r) => r.id === p.id)).length;
        if (s.deleted?.length) await tell(s, `Deleted ${s.deleted.length} draft${s.deleted.length === 1 ? "" : "s"} it could not fix: ${s.deleted.map((d) => d.title).join("; ")}`);
        const fromBefore = (s.checked ?? []).filter((c) => !s.seo?.[c.id]);
        if (fromBefore.length) await tell(s, `Checked ${fromBefore.length} draft${fromBefore.length === 1 ? "" : "s"} and published ${fromBefore.filter((c) => c.published).length}. Open Autopilot to see the rest.`);
        if (gaveUp) await tell(s, `${gaveUp} product${gaveUp === 1 ? " still has" : "s still have"} bad SEO after ${MAX_SEO_TRIES} tries. Open Autopilot to see what is missing.`);
        const chat = s.jobIds.length ? await chatOf(s) : null;
        if (chat) await reportWhenDone(s.jobIds, chat).catch((e: Error) => console.error("[autopilot] could not report to Telegram", e.message));
        return;
      }
    }
    await save(job, s);
  }
}

// ---------------------------------------------------------------- the queue

async function claim(): Promise<AIContentJob | null> {
  const next = await db.aIContentJob.findFirst({ where: { ...ANY_RUN, status: "QUEUED", runAfter: { lte: new Date() } }, select: { id: true } });
  if (!next) return null;
  const { count } = await db.aIContentJob.updateMany({ where: { id: next.id, status: "QUEUED" }, data: { status: "RUNNING", lockedAt: new Date() } });
  return count ? db.aIContentJob.findUnique({ where: { id: next.id } }) : null;
}

/** Starts the run that is due and takes the current one further (called by the background worker). */
export async function drainAutopilot() {
  await startDueRun();
  // A run whose server stopped halfway goes on from its last saved step.
  await db.aIContentJob.updateMany({ where: { ...ANY_RUN, status: "RUNNING", lockedAt: { lt: new Date(Date.now() - STALE_LOCK_MS) } }, data: { status: "QUEUED", lockedAt: null } });
  const job = await claim();
  if (!job) return;
  const s = job.output as unknown as RunState;
  // A run from before the two parts were split had both; it goes on as a run for new products.
  if (job.kind === RUN_JOB && (s.step === "repair" || s.step === "drafts")) s.step = "plan";
  s.settings = settingSchemas.autopilot.parse(s.settings);
  try {
    await runJob(job, s);
  } catch (e) {
    if (e instanceof GoneError) return;
    const where = { id: job.id, status: "RUNNING" as const };
    const back = { status: "QUEUED" as const, lockedAt: null, output: asJson(s) };
    if (e instanceof LaterError) {
      await db.aIContentJob.updateMany({ where, data: { ...back, runAfter: new Date(Date.now() + e.seconds * 1000) } });
      return;
    }
    const message = (e as Error).message.slice(0, 1000);
    if (e instanceof AIError && e.retryable && job.attempts < job.maxAttempts - 1) {
      await db.aIContentJob.updateMany({ where, data: { ...back, attempts: { increment: 1 }, error: message, runAfter: new Date(Date.now() + 60_000 * (job.attempts + 1)) } });
      return;
    }
    if (!(e instanceof AutopilotError || e instanceof AIError)) console.error(`[autopilot] run ${job.id} failed`, e);
    const { count } = await db.aIContentJob.updateMany({ where, data: { status: "FAILED", error: message, output: asJson(s), finishedAt: new Date(), lockedAt: null } });
    if (count) await tell(s, `The run stopped: ${message}`);
  }
}
