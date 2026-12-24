import { describe, expect, it, vi } from "vitest";
import { permissionForPath } from "@/lib/auth/permissions";
import { deletableAt, gapOf, needsSeoWork, notGoodEnough, personMustAct, type Draft, type Try } from "@/lib/autopilot/draft-rules";
import { BAD_SEO, MAX_REPAIRS, MAX_SEO_TRIES, pickRepairs } from "@/lib/autopilot/repair";
import { lastSlot, MAX_SEARCHES, nextSlot, planSearches, storeOrder, wordsFor } from "@/lib/autopilot/plan";
import { storeQuerySchema } from "@/lib/scraper/query-schema";
import { autopilotSettingsSchema, settingSchemas } from "@/lib/settings";

vi.mock("@/lib/db", () => ({ db: {} }));
const { sectionsToWrite } = await import("@/lib/seo/complete");

const { readCheck } = await import("@/lib/ai/autopilot-picks");

const at = (ist: string) => new Date(`${ist}:00+05:30`);
const schedule = (since: string, everyHours: number, hour: number) => ({ since: at(since).toISOString(), everyHours, hour });

describe("schedule", () => {
  it("waits for the first planned time after it was switched on", () => {
    const s = schedule("2026-12-23T16:00", 24, 9);
    expect(lastSlot(s, at("2026-12-23T23:00"))).toBeNull();
    expect(nextSlot(s, at("2026-12-23T23:00"))).toEqual(at("2026-12-24T09:00"));
    expect(lastSlot(s, at("2026-12-24T09:00"))).toEqual(at("2026-12-24T09:00"));
    expect(nextSlot(s, at("2026-12-24T09:00"))).toEqual(at("2026-12-25T09:00"));
  });

  it("keeps the hour in India for early mornings, which are the day before in UTC", () => {
    expect(nextSlot(schedule("2026-12-23T01:00", 24, 2), at("2026-12-23T01:30"))).toEqual(at("2026-12-23T02:00"));
  });

  it("starts short intervals the same day and long ones on the first possible day", () => {
    expect(nextSlot(schedule("2026-12-23T16:00", 6, 9), at("2026-12-23T16:01"))).toEqual(at("2026-12-23T21:00"));
    const weekly = schedule("2026-12-23T16:00", 168, 9);
    expect(nextSlot(weekly, at("2026-12-23T17:00"))).toEqual(at("2026-12-24T09:00"));
    expect(nextSlot(weekly, at("2026-12-25T00:00"))).toEqual(at("2026-12-31T09:00"));
  });

  it("makes up for a long sleep with the latest time only", () => {
    expect(lastSlot(schedule("2026-12-01T00:00", 24, 9), at("2026-12-23T16:00"))).toEqual(at("2026-12-23T09:00"));
  });
});

describe("planned searches", () => {
  const none = { keywords: [], season: [], audience: [], trends: false };

  it("moves through the keywords from run to run", () => {
    const keywords = ["a1", "b1", "c1"];
    expect([0, 1, 2].map((t) => planSearches({ ...none, keywords }, t).map((s) => s.words))).toEqual([["a1", "b1"], ["c1", "a1"], ["b1", "c1"]]);
  });

  it("gives every source a place and removes repeats", () => {
    const plan = planSearches({ keywords: ["air fryer", "tv"], audience: ["Air Fryer", "kettle"], season: ["room heater", "geyser"], trends: true }, 0);
    expect(plan.map((s) => s.from)).toEqual(["keyword", "trend", "season", "keyword", "audience"]);
    expect(plan.length).toBeLessThanOrEqual(MAX_SEARCHES);
    expect(planSearches(none, 3)).toEqual([]);
  });

  it("asks only for charts the stores have, and covers all of them", () => {
    const seen = new Set<string>();
    for (let t = 0; t < 27; t++) {
      const [s] = planSearches({ ...none, trends: true }, t);
      for (const q of Object.values(s.queries)) expect(storeQuerySchema.safeParse(q).success).toBe(true);
      seen.add(JSON.stringify(s.queries.amazon));
    }
    expect(seen.size).toBe(27);
  });

  it("asks Myntra only for what it sells, unless it is the only store", () => {
    const [shoes, heater] = planSearches({ ...none, keywords: ["running shoes", "room heater"] }, 0);
    const all = ["amazon", "flipkart", "myntra"] as const;
    expect(storeOrder(shoes, all, 2)).toEqual(["myntra", "amazon", "flipkart"]);
    expect(storeOrder(heater, all, 2)).toEqual(["amazon", "flipkart"]);
    expect(storeOrder(heater, ["myntra"], 1)).toEqual(["myntra"]);
    const [chart] = planSearches({ ...none, trends: true }, 0);
    expect(storeOrder(chart, all, 2)[0]).toBe("myntra");
    expect([wordsFor(chart, "amazon"), wordsFor(chart, "myntra"), wordsFor(shoes, "myntra")]).toEqual(["electronics", "men's t-shirts", "running shoes"]);
  });
});

it("is off and has a cost limit unless someone changes it", () => {
  expect(autopilotSettingsSchema.parse({})).toMatchObject({ enabled: false, publishDrafts: true, monthlyLimit: 10 });
});
it("the page needs the products permission", () => expect(permissionForPath("/admin/autopilot")).toBe("products"));

describe("SEO of the added products", () => {
  it("writes what is thin or missing, and leaves alone what only a person can add", () => {
    expect(sectionsToWrite([{ code: "faqs", message: "", section: "faqs" }, { code: "images", message: "" }], [{ code: "no_images" }])).toEqual(["faqs"]);
    expect(sectionsToWrite([], [{ code: "overview_brief" }])).toEqual([]);
  });
  it("writes a new overview when it repeats another page, and the search texts when there was no description", () => {
    expect(sectionsToWrite([], [{ code: "near_duplicate" }])).toEqual(["overview"]);
    expect(sectionsToWrite([{ code: "short_description", message: "", section: "shortDescription" }], [])).toEqual(["shortDescription", "seo"]);
  });
});

describe("bad SEO of products already on the site", () => {
  const now = at("2026-12-23T09:00");
  const p = (id: string, seoScore: number | null, status = "PUBLISHED") => ({ id, seoScore, status });
  const tried = (count: number, last: string) => new Map([["a", { count, last: at(last) }]]);

  it("takes only products below the limit, live and worst first", () => {
    const list = [p("draft", 10, "DRAFT"), p("ok", BAD_SEO), p("mid", 60), p("worst", 30), p("unscored", null)];
    expect(pickRepairs(list, new Map(), now).map((x) => x.id)).toEqual(["worst", "mid", "draft"]);
    expect(pickRepairs(Array.from({ length: 30 }, (_, i) => p(`p${i}`, i)), new Map(), now)).toHaveLength(MAX_REPAIRS);
  });

  it("never tries a product more often than allowed, and not twice in a row", () => {
    expect(pickRepairs([p("a", 30)], tried(MAX_SEO_TRIES, "2026-01-01T09:00"), now)).toEqual([]);
    expect(pickRepairs([p("a", 30)], tried(1, "2026-12-23T03:00"), now)).toEqual([]);
    expect(pickRepairs([p("a", 30)], tried(1, "2026-12-22T09:00"), now)).toHaveLength(1);
  });
});

describe("publishing drafts", () => {
  const draft = (change: Partial<Draft> = {}): Draft => ({ title: "boAt Rockerz 450", status: "DRAFT", publishedAt: null, missingFields: ["amazonApiData"], seoScore: 85, issues: [], ...change });
  const act = (change: Partial<Draft>, opts = {}) => personMustAct(draft(change), { held: false, titleIsLive: false, ...opts });

  it("lets a complete draft through", () => {
    expect(act({})).toBeNull();
    expect(needsSeoWork(draft())).toBe(false);
    expect(notGoodEnough(draft())).toBeNull();
  });

  it("leaves alone what a person kept back, took offline or marked", () => {
    expect(act({}, { held: true })).toMatch(/keep/);
    expect(act({ publishedAt: new Date() })).toMatch(/offline/);
    expect(act({ status: "REVIEW" })).toMatch(/review/);
    expect(act({ status: "REVIEW" }, { added: true })).toBeNull();
  });

  it("needs a name, picture, link and category, and no live twin", () => {
    for (const f of ["image", "affiliateLink", "category"]) expect(gapOf(draft({ missingFields: [f] }))).not.toBeNull();
    expect(gapOf(draft({ title: "Amazon product B0AAAAAAA1" }))).toMatch(/name/);
    expect(gapOf(draft())).toBeNull();
    expect(act({}, { titleIsLive: true })).toMatch(/same name/);
  });

  it("needs texts, a good score and no errors", () => {
    for (const bad of [{ missingFields: ["overview"] }, { seoScore: BAD_SEO - 1 }, { issues: [{ severity: "error" as const, code: "prohibited_claim", message: "Claim" }] }]) {
      expect(needsSeoWork(draft(bad))).toBe(true);
      expect(notGoodEnough(draft(bad))).not.toBeNull();
    }
    expect(notGoodEnough(draft({ issues: [{ severity: "warning", code: "specs", message: "" }] }))).toBeNull();
  });

  it("counts an unclear answer of the AI check as not passed", () => {
    expect(readCheck({ ok: true, problems: [] })).toBeNull();
    for (const bad of [null, {}, { ok: "true", problems: [] }, { ok: false, problems: [] }, { ok: true, problems: ["Wrong model."] }]) expect(readCheck(bad)).not.toBeNull();
  });
});

describe("deleting drafts that could not be fixed", () => {
  const since = at("2026-12-01T09:00");
  const draft = { status: "DRAFT", publishedAt: null as Date | null, missingFields: ["image"] };
  const t = (kind: Try["kind"], when: string, change: Partial<Try> = {}): Try => ({ kind, status: "COMPLETED", error: null, at: at(when), ...change });
  const failed = [t("fill", "2026-12-02T09:00"), t("fill", "2026-12-03T09:00")];
  const when = (p: Partial<typeof draft> = {}, o = {}) => deletableAt({ ...draft, ...p }, { tries: failed, inUse: false, changed: new Date(0), since, days: 7, ...o });

  it("counts the days from the last try, a later edit, or the moment it was switched on", () => {
    expect(when()).toEqual(at("2026-12-10T09:00"));
    expect(when({}, { changed: at("2026-12-05T09:00") })).toEqual(at("2026-12-12T09:00"));
    expect(when({}, { since: at("2026-12-20T09:00") })).toEqual(at("2026-12-27T09:00"));
  });

  it("never deletes what was live, is marked, is in a guide or was never tried", () => {
    expect(when({ publishedAt: new Date() })).toBeNull();
    expect(when({ status: "REVIEW" })).toBeNull();
    expect(when({}, { inUse: true })).toBeNull();
    expect(when({}, { tries: [] })).toBeNull();
  });

  it("does not blame the draft for a missing affiliate ID or category, or a failing AI", () => {
    expect(when({ missingFields: ["affiliateLink"] })).toBeNull();
    expect(when({ missingFields: ["category"] })).toBeNull();
    expect(when({}, { tries: [...failed, t("check", "2026-12-04T09:00", { status: "FAILED", error: "It could not be checked: no credit" })] })).toBeNull();
    expect(when({}, { tries: [...failed, t("seo", "2026-12-04T09:00", { status: "FAILED", error: "no credit" })] })).toBeNull();
    expect(when({}, { tries: [t("check", "2026-12-04T09:00", { status: "FAILED", error: "The page describes other earbuds." })] })).toEqual(at("2026-12-11T09:00"));
  });
});

it("settings saved with both stores now include Myntra, once", () => {
  const read = (v: object) => settingSchemas.autopilot.parse(v).stores;
  expect(read({ stores: ["flipkart", "amazon"] })).toEqual(["flipkart", "amazon", "myntra"]);
  expect(read({ stores: ["amazon"] })).toEqual(["amazon"]);
  expect(read({ stores: ["amazon", "flipkart"], myntraOffered: true })).toEqual(["amazon", "flipkart"]);
});

describe("settings saved before the two parts were split", () => {
  const read = (v: object) => settingSchemas.autopilot.parse(v);

  it("keep working the same way", () => {
    const old = { enabled: true, everyHours: 12, hour: 7, since: "2026-12-20T00:00:00.000Z", publishDrafts: false, repairSeo: true };
    expect(read(old)).toMatchObject({ enabled: true, publishNew: false, publishDrafts: false, fixDrafts: true, fixEveryHours: 12, fixHour: 7, fixSince: old.since, deleteSince: null, deleteAfterDays: 7 });
    expect(read({ ...old, enabled: false }).fixDrafts).toBe(false);
  });

  it("are left alone once they are split, and start switched off", () => {
    expect(read({ enabled: true, fixDrafts: false, publishDrafts: false })).toMatchObject({ fixDrafts: false, publishNew: true });
    expect(read({})).toMatchObject({ enabled: false, fixDrafts: false });
  });
});
