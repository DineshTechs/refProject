/**
 * AI texts sometimes list "the ingredient list is not provided in the verified facts" as a
 * drawback. That says something about our source, not about the product. These rules tell such
 * entries apart from real drawbacks and replace the internal wording. They run when a page is
 * shown, so the saved texts stay as they are.
 */

const MISSING =
  /\b(?:not|never|n't) (?:\w+ )?(?:provided|specified|detailed|mentioned|stated|listed|disclosed|given|available|confirmed|included in the (?:listing|facts|specifications))\b|\bnone are explicitly confirmed\b|\b(?:is|are) (?:absent|missing|unverified|unspecified)\b|\b(?:do|does) not (?:\w+ )?(?:specify|state|mention|detail|list|disclose|provide|confirm)\b|\blimited (?:\w+ ){0,3}(?:information|details|specifications)\b|\bno\b.{0,40}\bmentioned\b/i;
const VERIFY = /\b(?:must|should|needs? to|require[sd]?|requiring) (?:\w+ ){0,3}(?:be )?(?:\w+ )?(?:verif\w+|checking)\b/i;

/** True when a text only says that the listing leaves something out or that the buyer has to look it up. */
export function isListingGap(text: string) {
  return MISSING.test(text) || VERIFY.test(text);
}

/** Splits saved cons into real drawbacks and things the listing does not say. */
export function splitCons(cons: string[]) {
  return { cons: cons.filter((c) => !isListingGap(c)), checks: cons.filter(isListingGap) };
}

const SOURCE_WORDS =
  /\bthe (?:(?:current|given|provided|supplied|verified|available|basic|base|core|primary) )+(?:product |listing |feature )?(?:facts|data|details|information|specifications?|text|list|set)\b/gi;

/** "the verified facts" and the like become "the listing", which readers understand. */
export function plainSource(text: string) {
  return text
    .replace(SOURCE_WORDS, (m) => (m[0] === "T" ? "The listing details" : "the listing details"))
    .replace(/\b(in|from) the listing details\b/gi, "$1 the listing");
}

/** Questions the page cannot answer are left out: the first sentence already says so. */
export function answeredFaqs<T extends { answer: string }>(faqs: T[]) {
  return faqs.filter((f) => !isListingGap(f.answer.split(/(?<=[.!?])\s/)[0]));
}
