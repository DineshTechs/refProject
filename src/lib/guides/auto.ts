import "server-only";
import { AIError } from "@/lib/ai/client";
import { generateGuideContent } from "@/lib/ai/guide-content";
import { findTopics, pickProducts, researchTopic, searchWords, type FoundTopic, type TopicResearch } from "@/lib/ai/guide-research";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { audit } from "@/lib/audit";
import { EditorialError, saveGuide, setGuideStatus } from "@/lib/content/editorial";
import { db } from "@/lib/db";
import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import { budgetOf, formatBudget, isPlainTopic, parseTopic, titleTopic, topicKey, topicSlug, topicTitle, type GuideTopic, type TitleTopic } from "@/lib/guides/topic";
import { applyManualMedia } from "@/lib/import/manual-media";
import { refreshCompleteness, runProductSeo, setProductStatus } from "@/lib/products/service";
import type { ListItem, PriceRange } from "@/lib/scraper/amazon-list";
import { FindLimitError, findProducts, importFoundProducts } from "@/lib/scraper/find-products";
import { itemStore, STORES, storesFor, type Store } from "@/lib/scraper/stores";
import { getSettings } from "@/lib/settings";
import { slugify, uniqueSlug } from "@/lib/slug";
import type { AIContentJob, Prisma } from "@prisma/client";

/**
 * Automatic budget guides ("Best gaming phones under ₹20,000").
 *
 * Each guide is an AIContentJob that the background worker takes through these
 * steps, saving its state after each one: research the topic on the web
 * (recommended models and the ASINs in the pages found), add products from the
 * store's own price-filtered search when it answers, let AI pick the ones that
 * fit, import them through the normal import queue, write the guide from the
 * imported facts, and save it with its SEO fields.
 *
 * Whether a product fits the budget is decided by the pages that recommend it,
 * the store's price filter and, once connected, prices from the official APIs.
 * No scraped price is saved.
 */

export const TOPICS_JOB = "guide_topics";
export const GUIDE_JOB = "guide_auto";
const KINDS = [TOPICS_JOB, GUIDE_JOB];

export const MAX_GUIDES_AT_ONCE = 10;
const LIST_SIZE = 30;
const WAIT_SECONDS = 15;
/** Imports that take longer than this are left out of the guide. */
const MAX_WAIT_MS = 3 * 60 * 60_000;
const STALE_LOCK_MS = 20 * 60_000;
/** After a store blocks the server, asking again for every guide only makes it worse. */
const BLOCK_PAUSE_MS = 10 * 60_000;

export class AutoGuideError extends Error {}
/** Put the job back in the queue; not a failure. */
class LaterError extends Error {
  constructor(public seconds: number) {
    super("later");
  }
}
/** The job was removed while it ran. */
class GoneError extends Error {}

type Step = "plan" | "research" | "find" | "blocked" | "pick" | "import" | "wait" | "write" | "done";
type PickedProduct = { title: string; productId?: string; jobId?: string };

export type GuideJobState = {
  topic: TitleTopic;
  /** Title and language chosen in the guide editor. Without a title the guide is named after its topic. */
  title?: string;
  language?: string;
  /** Stores to try. */
  stores: Store[];
  count: number;
  publish: boolean;
  adminId: string;
  step: Step;
  research?: TopicResearch | null;
  candidates?: ListItem[];
  categoryId?: string | null;
  blocked?: { store: Store; url: string; error: string } | null;
  picks?: PickedProduct[];
  waitingSince?: number;
  notes: string[];
};

type TopicsState = { topics: FoundTopic[]; sources: string[]; searched: boolean };

/** Cheap accessories share the search words ("tablet cover"), so the list starts at 40% of the budget. */
export const priceRange = (budget: number): PriceRange => ({ min: Math.floor(budget * 0.4), max: budget });

const titleOf = (s: GuideJobState) => s.title ?? topicTitle(s.topic);

const pausedUntil: Record<Store, number> = { amazon: 0, flipkart: 0, myntra: 0 };

// ---------------------------------------------------------------- starting jobs

/** Topic keys that have a guide or one being made. */
async function coveredTopics(): Promise<{ keys: Set<string>; titles: string[] }> {
  const [guides, jobs] = await Promise.all([
    db.buyingGuide.findMany({ where: { kind: "BUYING", status: { not: "ARCHIVED" } }, select: { title: true }, orderBy: { updatedAt: "desc" } }),
    db.aIContentJob.findMany({ where: { kind: GUIDE_JOB, status: { in: ["QUEUED", "RUNNING", "PARTIAL"] } }, select: { output: true } }),
  ]);
  const topics = [...guides.map((g) => parseTopic(g.title)), ...jobs.map((j) => (j.output as GuideJobState | null)?.topic ?? null)].filter((t) => t !== null);
  return { keys: new Set(topics.map(topicKey)), titles: topics.map(topicTitle) };
}

/** Starts a search for the latest topics, or returns the one already running. */
export async function startTopicSearch() {
  const active = await db.aIContentJob.findFirst({ where: { kind: TOPICS_JOB, status: { in: ["QUEUED", "RUNNING"] } }, select: { id: true } });
  return active ?? db.aIContentJob.create({ data: { kind: TOPICS_JOB }, select: { id: true } });
}

export async function startGuides(topics: GuideTopic[], opts: Pick<GuideJobState, "stores" | "count" | "publish" | "adminId">): Promise<{ started: number; skipped: string[] }> {
  const { keys } = await coveredTopics();
  const skipped: string[] = [];
  let started = 0;
  for (const topic of topics.slice(0, MAX_GUIDES_AT_ONCE)) {
    const key = topicKey(topic);
    if (keys.has(key)) {
      skipped.push(topicTitle(topic));
      continue;
    }
    keys.add(key);
    const state: GuideJobState = { topic, ...opts, step: "research", notes: [] };
    await db.aIContentJob.create({ data: { kind: GUIDE_JOB, output: state as unknown as Prisma.InputJsonValue } });
    started++;
  }
  await audit({ adminId: opts.adminId, action: "guide.auto_start", entityType: "BuyingGuide", details: { topics: topics.map(topicTitle), started } });
  return { started, skipped };
}

/** Starts one guide from a title typed in the guide editor. */
export async function startGuideFromTitle(input: { title: string; language: "en" | "hi" }, opts: Pick<GuideJobState, "stores" | "count" | "publish" | "adminId">) {
  const typed = input.title.trim().replace(/\s+/g, " ");
  const title = typed[0].toUpperCase() + typed.slice(1);
  const topic = titleTopic(title);
  const same = (t: string | undefined) => t?.toLowerCase() === title.toLowerCase();
  const [guides, jobs, covered] = await Promise.all([
    db.buyingGuide.findMany({ where: { status: { not: "ARCHIVED" } }, select: { title: true } }),
    db.aIContentJob.findMany({ where: { kind: GUIDE_JOB, status: { in: ["QUEUED", "RUNNING", "PARTIAL"] } }, select: { output: true } }),
    coveredTopics(),
  ]);
  if (guides.some((g) => same(g.title)) || jobs.some((j) => same((j.output as GuideJobState | null)?.title)) || (isPlainTopic(title) && covered.keys.has(topicKey(topic))))
    throw new AutoGuideError("There is already a guide for this title, or one being made. Look in Buying Guides.");
  const state: GuideJobState = { topic, title, language: input.language, ...opts, step: "plan", notes: [] };
  await db.aIContentJob.create({ data: { kind: GUIDE_JOB, output: state as unknown as Prisma.InputJsonValue } });
  await audit({ adminId: opts.adminId, action: "guide.auto_start", entityType: "BuyingGuide", details: { topics: [title], started: 1 } });
}

async function guideJob(id: string) {
  const job = await db.aIContentJob.findUnique({ where: { id } });
  if (!job || job.kind !== GUIDE_JOB) throw new AutoGuideError("That guide is no longer in the list.");
  return { job, state: job.output as unknown as GuideJobState };
}

const merge = (first: ListItem[], more: ListItem[]) => [...first, ...more.filter((i) => !first.some((x) => x.asin === i.asin))];

/** Continues a guide with the products of a copied store page, or of product links the admin gave. */
export async function continueWithProducts(id: string, items: ListItem[]) {
  const { job, state } = await guideJob(id);
  if (job.status !== "PARTIAL" || !state.blocked) throw new AutoGuideError("This guide is not waiting for a store page.");
  const next: GuideJobState = { ...state, step: "pick", candidates: merge(state.research?.products ?? [], items).slice(0, LIST_SIZE), blocked: null };
  await db.aIContentJob.updateMany({ where: { id, status: "PARTIAL" }, data: { status: "QUEUED", runAfter: new Date(), output: next as unknown as Prisma.InputJsonValue } });
}

/** Tries a stopped guide again from the step where it stopped. */
export async function retryGuide(id: string) {
  const { job, state } = await guideJob(id);
  if (job.status !== "FAILED" && job.status !== "PARTIAL") throw new AutoGuideError("This guide is still being made.");
  for (const s of state.stores) pausedUntil[s] = 0;
  // Too few products fit: a fresh list is the only thing that can change that.
  const step: Step = state.step === "blocked" || state.step === "pick" ? "find" : state.step;
  await db.aIContentJob.updateMany({
    where: { id, status: job.status },
    data: { status: "QUEUED", attempts: 0, error: null, runAfter: new Date(), finishedAt: null, output: { ...state, step, blocked: null } as unknown as Prisma.InputJsonValue },
  });
}

/** Takes a guide off the list. The guide itself and its products stay. */
export async function removeGuideJob(id: string) {
  await db.aIContentJob.deleteMany({ where: { id, kind: GUIDE_JOB } });
}

/** Publishes a finished guide together with those of its products that are still drafts. */
export async function publishWithProducts(guideId: string, adminId: string) {
  const items = await db.buyingGuideProduct.findMany({ where: { guideId, product: { status: { not: "PUBLISHED" } } }, select: { productId: true, product: { select: { title: true } } } });
  const results = await setProductStatus(items.map((i) => i.productId), "PUBLISHED", adminId);
  const failed = results.filter((r) => !r.ok).map((r) => `${items.find((i) => i.productId === r.id)?.product.title ?? r.id}: ${r.reason}`);
  if (failed.length) throw new AutoGuideError(`Not published yet. Complete or remove these products first. ${failed.join(" · ")}`);
  await setGuideStatus(guideId, "PUBLISHED");
  await audit({ adminId, action: "guide.status", entityType: "BuyingGuide", entityId: guideId, details: { status: "PUBLISHED", products: items.length } });
}

/** Saves pictures for products of a guide that have none (their store page could not be read). */
export async function addPictures(guideId: string, images: { id: string; url: string }[]) {
  const items = await db.buyingGuideProduct.findMany({
    where: { guideId, productId: { in: images.map((i) => i.id) }, product: { images: { none: {} } } },
    select: { productId: true, product: { select: { title: true } } },
  });
  for (const { productId, product } of items) {
    await applyManualMedia(productId, { images: [images.find((i) => i.id === productId)!.url], imageAlt: product.title });
    await refreshCompleteness(productId);
    await runProductSeo(productId);
  }
}

// ---------------------------------------------------------------- what the admin screen shows

const STEP_LABEL: Record<Step, string> = {
  plan: "Reading the title",
  research: "Searching the web",
  find: "Finding products in the store",
  blocked: "Needs the store page",
  pick: "Choosing products",
  import: "Adding products",
  wait: "Collecting product details",
  write: "Writing the guide",
  done: "Finished",
};

export async function autoGuideStatus() {
  const [search, latest, jobs, covered] = await Promise.all([
    db.aIContentJob.findFirst({ where: { kind: TOPICS_JOB }, orderBy: { createdAt: "desc" } }),
    db.aIContentJob.findFirst({ where: { kind: TOPICS_JOB, status: "COMPLETED" }, orderBy: { createdAt: "desc" } }),
    db.aIContentJob.findMany({ where: { kind: GUIDE_JOB }, orderBy: { createdAt: "desc" }, take: 30 }),
    coveredTopics(),
  ]);
  const guides = await db.buyingGuide.findMany({
    where: { id: { in: jobs.flatMap((j) => (j.guideId ? [j.guideId] : [])) } },
    select: { id: true, title: true, slug: true, status: true, seoScore: true, items: { select: { product: { select: { id: true, title: true, asin: true, marketplace: true, status: true, _count: { select: { images: true } } } } } } },
  });
  const found = latest?.output as TopicsState | null | undefined;
  return {
    search: {
      running: search?.status === "QUEUED" || search?.status === "RUNNING",
      error: search?.status === "FAILED" ? search.error : null,
      at: latest?.finishedAt?.toISOString() ?? null,
      searched: found?.searched ?? false,
      sources: found?.sources ?? [],
      topics: (found?.topics ?? []).map((t) => ({ ...t, title: topicTitle(t), covered: covered.keys.has(topicKey(t)) })),
    },
    guides: jobs.map((j) => {
      const s = j.output as unknown as GuideJobState;
      const g = guides.find((x) => x.id === j.guideId);
      return {
        id: j.id,
        title: g?.title ?? titleOf(s),
        status: j.status as string,
        step: STEP_LABEL[s.step],
        error: j.error,
        notes: s.notes,
        sources: s.research?.sources ?? [],
        blocked:
          j.status === "PARTIAL" && s.blocked
            ? { ...s.blocked, max: s.topic.budget, searched: !!s.research, found: s.research?.products.map((p) => p.title) ?? [], models: (s.research?.models ?? []).filter((m) => !s.research?.products.some((p) => p.title === m)).slice(0, 10) }
            : null,
        guide: g
          ? { id: g.id, slug: g.slug, status: g.status as string, seoScore: g.seoScore, products: g.items.length, drafts: g.items.filter((i) => i.product.status !== "PUBLISHED").length,
              noPicture: g.items
                .filter((i) => !i.product._count.images)
                .map(({ product: p }) => ({
                  id: p.id,
                  model: s.picks?.find((x) => x.productId === p.id)?.title ?? p.title,
                  store: (p.marketplace === FLIPKART_MARKETPLACE ? "flipkart" : p.marketplace === MYNTRA_MARKETPLACE ? "myntra" : "amazon") as Store,
                })) }
          : null,
      };
    }),
  };
}
export type AutoGuideStatus = Awaited<ReturnType<typeof autoGuideStatus>>;

// ---------------------------------------------------------------- the steps

/** Saves progress. Throws when the admin removed the guide meanwhile. */
async function save(job: AIContentJob, state: GuideJobState, data: Prisma.AIContentJobUpdateManyMutationInput = {}) {
  const { count } = await db.aIContentJob.updateMany({
    where: { id: job.id, status: "RUNNING" },
    data: { output: state as unknown as Prisma.InputJsonValue, lockedAt: new Date(), ...data },
  });
  if (!count) throw new GoneError();
}

/** A typed title can say more than a store search understands. */
async function plan(s: GuideJobState) {
  const title = titleOf(s);
  const product = await searchWords(title);
  if (product.length < 2) throw new AutoGuideError(`"${title}" does not say which products to compare. Name them in the title, such as "Best air fryers for small families".`);
  s.topic = { product, budget: budgetOf(title) };
  s.step = "research";
}

async function research(s: GuideJobState) {
  s.research = null;
  if (!(await webResearchAvailable())) s.notes.push("Not searched on the web, because that needs a Claude or OpenAI key. The products come from the store's own list.");
  else {
    try {
      s.research = await researchTopic(s.topic, titleOf(s), storesFor(s.stores, s.topic.product));
      if (!s.research) s.notes.push("The web search found no usable recommendations, so products were chosen from the store's list.");
    } catch (e) {
      s.notes.push(`Web search failed, so products were chosen from the store's list. ${(e as Error).message}`);
    }
  }
  s.step = "find";
}

/**
 * Candidates: the products the web search led to, plus products within the
 * budget from the first store that answers. The store usually blocks servers, so
 * two products from the web are enough to go on without it.
 */
async function find(s: GuideJobState) {
  const web = (s.research?.products ?? []).filter((i) => s.stores.includes(itemStore(i)));
  const price = s.topic.budget ? priceRange(s.topic.budget) : undefined;
  let blocked: GuideJobState["blocked"] = null;
  // Fashion and beauty start at Myntra; other things are not asked there.
  const stores = storesFor(s.stores, s.topic.product).sort((a, b) => Number(b === "myntra") - Number(a === "myntra"));
  for (const store of stores) {
    if (Date.now() < pausedUntil[store] && stores.some((x) => Date.now() >= pausedUntil[x])) continue;
    let r;
    try {
      r = await findProducts({ store, query: { kind: "search", keyword: s.topic.product, sort: "featured", price } }, LIST_SIZE, s.adminId, undefined, { keepExisting: true });
    } catch (e) {
      if (e instanceof FindLimitError) throw new LaterError(60);
      throw e;
    }
    if (r.items && merge(web, r.items).length >= 2) {
      s.candidates = merge(web, r.items).slice(0, LIST_SIZE);
      s.step = "pick";
      return;
    }
    if (!r.items && r.blocked) pausedUntil[store] = Date.now() + BLOCK_PAUSE_MS;
    blocked ??= { store, url: r.url, error: r.items ? `${STORES[store].label} listed fewer than 2 products for this search.` : r.error };
  }
  if (web.length >= 2) {
    s.notes.push(`Made only from products found in the web search (${web.length}), because the store did not answer.`);
    s.candidates = web;
    s.step = "pick";
    return;
  }
  if (!blocked) throw new LaterError(60);
  s.blocked = blocked;
  s.step = "blocked";
}

async function pick(s: GuideJobState) {
  const candidates = s.candidates ?? [];
  const categories = await db.category.findMany({ where: { isActive: true }, select: { id: true, name: true } });
  const { picks: chosen, category } = await pickProducts(
    s.topic,
    candidates.map((c) => c.title),
    { models: s.research?.models ?? [], categories: categories.map((c) => c.name), count: s.count, title: titleOf(s) },
  );
  if (chosen.length < 2) throw new AutoGuideError(`Only ${chosen.length} of the ${candidates.length} products listed fit "${titleOf(s)}". A guide needs at least 2. Try another ${s.title ? "title" : "store or budget"}.`);
  s.candidates = chosen.map((i) => candidates[i]);
  // "Redmi Pad SE" does not say what it is, but the topic and the list do.
  s.categoryId = categories.find((c) => c.name === category)?.id ?? (await suggestCategoryId({ text: s.topic.product }));
  s.step = "import";
}

async function importPicks(s: GuideJobState) {
  const items = s.candidates ?? [];
  const amazon = getMarketplace((await getSettings("amazon")).marketplace).code;
  const ids = items.map((i) => i.asin);
  const [products, links] = await Promise.all([
    db.product.findMany({ where: { marketplace: { in: [amazon, FLIPKART_MARKETPLACE, MYNTRA_MARKETPLACE] }, asin: { in: ids } }, select: { id: true, asin: true } }),
    db.affiliateLink.findMany({ where: { marketplace: { in: [FLIPKART_MARKETPLACE, MYNTRA_MARKETPLACE] }, externalId: { in: ids } }, select: { productId: true, externalId: true } }),
  ]);
  const existing = new Map([...links.map((l) => [l.externalId!, l.productId] as const), ...products.map((p) => [p.asin, p.id] as const)]);
  const results = await importFoundProducts(
    items.filter((i) => !existing.has(i.asin)) as Parameters<typeof importFoundProducts>[0],
    { mode: s.publish ? "PUBLISH" : "DRAFT", categoryId: s.categoryId ?? undefined, research: await webResearchAvailable(), adminId: s.adminId },
  );
  s.picks = items.map((i) => {
    const r = results.find((x) => x.asin === i.asin);
    if (r?.error) s.notes.push(`${i.title}: ${r.error}`);
    return { title: i.title, productId: existing.get(i.asin) ?? r?.productId, jobId: r?.jobId };
  });
  s.waitingSince = Date.now();
  s.step = "wait";
}

async function wait(s: GuideJobState) {
  const jobIds = (s.picks ?? []).flatMap((p) => (p.jobId ? [p.jobId] : []));
  const jobs = await db.importJob.findMany({ where: { id: { in: jobIds } }, select: { id: true, status: true, productId: true, error: true } });
  const active = jobs.some((j) => j.status === "QUEUED" || j.status === "RUNNING");
  if (active && Date.now() - (s.waitingSince ?? 0) < MAX_WAIT_MS) throw new LaterError(WAIT_SECONDS);
  for (const p of s.picks ?? []) {
    const j = jobs.find((x) => x.id === p.jobId);
    if (!j) continue;
    if (j.status === "COMPLETED" || j.status === "PARTIAL") p.productId = j.productId ?? p.productId;
    else s.notes.push(`Left out, its import did not finish: ${p.title}${j.error ? ` (${j.error})` : ""}`);
  }
  s.step = "write";
}

/** Products of the guide in order, without those an official API now prices above the budget. */
async function guideProducts(s: GuideJobState) {
  const { budget } = s.topic;
  const ids = [...new Set((s.picks ?? []).flatMap((p) => (p.productId ? [p.productId] : [])))];
  const rows = await db.product.findMany({
    where: { id: { in: ids }, status: { not: "ARCHIVED" } },
    select: { id: true, title: true, status: true, primaryCategoryId: true, priceAmount: true, affiliateLinks: { where: { marketplace: FLIPKART_MARKETPLACE }, select: { priceAmount: true } } },
  });
  return ids
    .flatMap((id) => rows.find((r) => r.id === id) ?? [])
    .filter((p) => {
      const prices = [p.priceAmount, ...p.affiliateLinks.map((l) => l.priceAmount)].filter((x) => x !== null);
      const fits = !budget || !prices.length || Math.min(...prices) <= budget;
      if (!fits) s.notes.push(`Left out, now above ${formatBudget(budget)}: ${p.title}`);
      return fits;
    });
}

const mostCommon = (ids: (string | null)[]) => {
  const n = new Map<string, number>();
  for (const id of ids) if (id) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

async function write(job: AIContentJob, s: GuideJobState): Promise<Prisma.AIContentJobUpdateManyMutationInput & { guideId: string }> {
  const products = await guideProducts(s);
  if (products.length < 2) throw new AutoGuideError(`Only ${products.length} product${products.length === 1 ? "" : "s"} could be added, and a guide needs at least 2.`);
  const title = titleOf(s);
  const categoryId = mostCommon(products.map((p) => p.primaryCategoryId));
  const language = s.language ?? (await getSettings("ai")).language;
  const gen = await generateGuideContent({
    title,
    productIds: products.map((p) => p.id),
    categoryId,
    language,
    focus: s.research?.factors.length ? `Current guides on the web tell buyers to look at: ${s.research.factors.join("; ")}` : undefined,
  });
  const v = gen.values;
  // Only products the text covers: one without enough facts is not written about.
  const items = products.flatMap((p) => v.items.find((i) => i.productId === p.id) ?? []);
  if (items.length < 2) throw new AutoGuideError("Too few of the products have enough details to write about. Complete them, then try again.");
  const slug = await uniqueSlug(s.title ? slugify(s.title) : topicSlug(s.topic), async (x) => !!(await db.buyingGuide.findUnique({ where: { slug: x }, select: { id: true } })));
  const guide = await saveGuide(null, {
    title,
    slug,
    language,
    categoryId,
    intro: v.intro,
    howToChoose: v.howToChoose,
    body: v.body,
    items,
    faqs: v.faqs.map((f) => ({ question: f.question.slice(0, 300), answer: f.answer.slice(0, 2000) })),
    seo: { metaTitle: v.metaTitle, metaDescription: v.metaDescription },
  });
  await audit({ adminId: s.adminId, action: "guide.create", entityType: "BuyingGuide", entityId: guide.id, details: { auto: true } });
  s.notes.push(...gen.warnings);
  if (s.publish) {
    const drafts = products.filter((p) => p.status !== "PUBLISHED" && items.some((i) => i.productId === p.id)).length;
    try {
      if (drafts) throw new EditorialError(`${drafts} of its ${items.length} products still need your check.`);
      await setGuideStatus(guide.id, "PUBLISHED");
    } catch (e) {
      if (!(e instanceof EditorialError)) throw e;
      s.notes.push(`Saved as a draft: ${e.message}`);
    }
  }
  s.step = "done";
  return { guideId: guide.id, model: gen.model, promptTokens: gen.usage.prompt, completionTokens: gen.usage.completion, validation: { warnings: gen.warnings } };
}

async function runGuide(job: AIContentJob) {
  const s = job.output as unknown as GuideJobState;
  while (true) {
    switch (s.step) {
      case "plan":
        await plan(s);
        break;
      case "research":
        await research(s);
        break;
      case "find":
        await find(s);
        break;
      case "pick":
        await pick(s);
        break;
      case "import":
        await importPicks(s);
        break;
      case "wait":
        await wait(s);
        break;
      case "blocked":
        return save(job, s, { status: "PARTIAL", lockedAt: null, lockedBy: null });
      case "write":
        return save(job, s, { ...(await write(job, s)), status: "COMPLETED", error: null, finishedAt: new Date(), lockedAt: null, lockedBy: null });
      case "done":
        return save(job, s, { status: "COMPLETED", finishedAt: new Date(), lockedAt: null, lockedBy: null });
    }
    await save(job, s);
  }
}

async function runTopicSearch(job: AIContentJob) {
  const [covered, categories, search] = await Promise.all([
    coveredTopics(),
    db.category.findMany({ where: { isActive: true }, select: { name: true }, take: 60 }),
    webResearchAvailable(),
  ]);
  const found: TopicsState = await findTopics({ covered: covered.titles, skip: covered.keys, categories: categories.map((c) => c.name), search });
  await db.aIContentJob.updateMany({ where: { id: job.id }, data: { status: "COMPLETED", output: found as unknown as Prisma.InputJsonValue, error: null, finishedAt: new Date(), lockedAt: null } });
}

// ---------------------------------------------------------------- the queue

async function claim(): Promise<AIContentJob | null> {
  const next = await db.aIContentJob.findFirst({ where: { kind: { in: KINDS }, status: "QUEUED", runAfter: { lte: new Date() } }, orderBy: { runAfter: "asc" }, select: { id: true } });
  if (!next) return null;
  const { count } = await db.aIContentJob.updateMany({ where: { id: next.id, status: "QUEUED" }, data: { status: "RUNNING", lockedAt: new Date() } });
  return count ? db.aIContentJob.findUnique({ where: { id: next.id } }) : null;
}

async function run(job: AIContentJob) {
  try {
    await (job.kind === TOPICS_JOB ? runTopicSearch(job) : runGuide(job));
  } catch (e) {
    if (e instanceof GoneError) return;
    const back = { status: "QUEUED" as const, lockedAt: null };
    if (e instanceof LaterError) {
      await db.aIContentJob.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { ...back, runAfter: new Date(Date.now() + e.seconds * 1000) } });
      return;
    }
    const message = (e as Error).message.slice(0, 1000);
    if (e instanceof AIError && e.retryable && job.attempts < job.maxAttempts - 1) {
      await db.aIContentJob.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { ...back, attempts: { increment: 1 }, error: message, runAfter: new Date(Date.now() + 60_000 * (job.attempts + 1)) } });
      return;
    }
    if (!(e instanceof AutoGuideError || e instanceof AIError)) console.error(`[guides] job ${job.id} failed`, e);
    await db.aIContentJob.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { status: "FAILED", error: message, finishedAt: new Date(), lockedAt: null } });
  }
}

/** Runs waiting guide jobs one after another (called by the background worker). */
export async function drainGuideJobs(max = 5) {
  // A guide whose server stopped halfway goes on from its last saved step.
  await db.aIContentJob.updateMany({ where: { kind: { in: KINDS }, status: "RUNNING", lockedAt: { lt: new Date(Date.now() - STALE_LOCK_MS) } }, data: { status: "QUEUED", lockedAt: null } });
  for (let n = 0; n < max; n++) {
    const job = await claim();
    if (!job) return;
    await run(job);
  }
}
