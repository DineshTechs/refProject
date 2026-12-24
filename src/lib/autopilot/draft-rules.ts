/** Which drafts Autopilot may publish. Pure, so every rule can be tested. The AI check comes on top (drafts.ts). */
import { BAD_SEO } from "@/lib/autopilot/repair";
import type { SeoIssue } from "@/lib/seo/score";

/** AI checks per draft. After that a person has to look, or press "Check again". */
export const MAX_CHECKS = 2;

/** Tries to fill a missing name, picture, link or category by itself. */
export const MAX_FILLS = 2;

/** Stand-in names given when an import knew nothing. */
export const NO_NAME = /^\s*$|^(?:amazon|flipkart|myntra) product\b/i;

export type Draft = {
  title: string;
  status: string;
  /** Set when the product was live before. */
  publishedAt: Date | null;
  missingFields: string[];
  seoScore: number | null;
  issues: Pick<SeoIssue, "severity" | "code" | "message">[];
};

/** Decisions of a person that Autopilot respects. Costs nothing to look at, so it is looked at again in every run. */
export function personMustAct(p: Draft, opts: { held: boolean; titleIsLive: boolean; /** Just added by Autopilot, so nobody marked it. */ added?: boolean }): string | null {
  if (opts.held) return "You keep it as a draft.";
  if (p.publishedAt) return "It was live before and was taken offline, so Autopilot leaves it alone.";
  if (p.status === "REVIEW" && !opts.added) return "It is marked for review.";
  if (opts.titleIsLive) return "A live product has the same name.";
  return null;
}

/** What a page cannot go live without. Autopilot tries to fill it (gaps.ts); what it cannot fill, a person has to add. */
export function gapOf(p: Pick<Draft, "title" | "missingFields">): string | null {
  if (NO_NAME.test(p.title)) return "Its product name is missing and could not be read from the store.";
  if (p.missingFields.includes("image")) return "It has no picture, and none could be read from the store. Add one.";
  if (p.missingFields.includes("affiliateLink")) return "It has no affiliate link, and none could be made. Check your affiliate ID in the settings, or add the link.";
  if (p.missingFields.includes("category")) return "It has no category, and none could be set. Choose or add one.";
  return null;
}

const DAY_MS = 24 * 3600_000;
/** The AI or the server failed, which says nothing about the draft. */
const NOT_ITS_FAULT = /^(It could not be checked|The check did not finish)/;

export type Try = { kind: "check" | "seo" | "fill"; status: string; error: string | null; at: Date };

/**
 * When a draft that Autopilot could not fix may be deleted, or null for never.
 * Only called for drafts whose tries are used up and that no person keeps back,
 * took offline or marked. `changed` is the last time a person or import changed it.
 */
export function deletableAt(p: Pick<Draft, "status" | "publishedAt" | "missingFields">, opts: { tries: Try[]; inUse: boolean; changed: Date; since: Date; days: number }): Date | null {
  if (p.status !== "DRAFT" || p.publishedAt || opts.inUse) return null;
  // Without an affiliate ID in the settings every draft would fail, and a category is missing only when AI did not answer.
  if (p.missingFields.includes("affiliateLink") || p.missingFields.includes("category")) return null;
  const last = (kind: Try["kind"]) => opts.tries.filter((t) => t.kind === kind).sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  const [check, seo, fill] = [last("check"), last("seo"), last("fill")];
  if (!check && !seo && !fill) return null;
  if (check && (check.status === "RUNNING" || NOT_ITS_FAULT.test(check.error ?? ""))) return null;
  // These two end as FAILED only when the work itself broke off.
  if ([seo, fill].some((t) => t && t.status !== "COMPLETED")) return null;
  const from = Math.max(opts.since.getTime(), opts.changed.getTime(), ...opts.tries.map((t) => t.at.getTime()));
  return new Date(from + opts.days * DAY_MS);
}

/** Errors that new text can solve. */
const TEXT_ERRORS = new Set(["copied_source", "prohibited_claim", "meta_description_missing"]);
const errors = (p: Draft) => p.issues.filter((i) => i.severity === "error");
const noText = (p: Draft) => p.missingFields.includes("overview") || p.missingFields.includes("shortDescription");

export const needsSeoWork = (p: Draft) => p.seoScore === null || p.seoScore < BAD_SEO || noText(p) || errors(p).some((i) => TEXT_ERRORS.has(i.code));

/** Why the page itself is not good enough yet, after the SEO work. */
export function notGoodEnough(p: Draft): string | null {
  if (noText(p)) return "Its description could not be written, usually because too few details are known.";
  if ((p.seoScore ?? 0) < BAD_SEO) return `Its SEO score is ${p.seoScore ?? 0}, below ${BAD_SEO}.`;
  return errors(p)[0]?.message ?? null;
}
