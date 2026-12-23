/** Which drafts Autopilot may publish. Pure, so every rule can be tested. The AI check comes on top (drafts.ts). */
import { BAD_SEO } from "@/lib/autopilot/repair";
import type { SeoIssue } from "@/lib/seo/score";

/** Existing drafts checked per run. Products the run itself added come on top. */
export const MAX_DRAFTS = 10;
/** AI checks per draft. After that a person has to look, or press "Check again". */
export const MAX_CHECKS = 2;

/** Tries to fill a missing name, picture, link or category by itself. */
export const MAX_FILLS = 2;

/** Stand-in names given when an import knew nothing. */
export const NO_NAME = /^\s*$|^(?:amazon|flipkart) product\b/i;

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
  if (p.missingFields.includes("category")) return "None of your categories fits it. Choose or add one.";
  return null;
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
