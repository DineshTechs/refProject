/** Budget guide topics such as "gaming phone under ₹20,000". Pure: shared by the server, the admin screen and the public guide page. */
import { slugify } from "@/lib/slug";

export type GuideTopic = {
  /** Kind of product as shoppers write it, e.g. "gaming phones". */
  product: string;
  /** Upper price limit in whole rupees. */
  budget: number;
};

/** A guide made from a title someone typed may have no price limit. */
export type TitleTopic = { product: string; budget: number | null };

export const MIN_BUDGET = 100;
export const MAX_BUDGET = 1_00_00_000;

const NUMBER = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)(?!\d|[.,]\d)(?:\s*(k|thousand|lakhs?|lacs?))?\b`;
// "under 10 kg" and "under 500 W" are not budgets.
const NOT_MONEY = String.raw`(?!\s*(?:kg|kgs|g|gm|grams?|w|watts?|l|ltr|lit(?:er|re)s?|inch(?:es)?|"|cm|mm|mah|gb|tb|hz|min(?:utes)?|years?)\b)`;
const LIMIT = String.raw`\b(?:under|below|within|up\s?to|less than|upto)\s*`;
const BUDGET_RE = new RegExp(LIMIT + NUMBER + NOT_MONEY, "i");
const MULTIPLIER = (unit: string | undefined) => (!unit ? 1 : /^(k|thousand)$/i.test(unit) ? 1000 : 1_00_000);

export const formatBudget = (budget: number) => `₹${budget.toLocaleString("en-IN")}`;

/** Reads "best gaming laptop under 50000", "tablets below ₹15k" or "phones under 1.5 lakh". Null without a product or a budget. */
export function parseTopic(text: string): GuideTopic | null {
  const budget = budgetOf(text);
  if (!budget) return null;
  const product = cleanProduct(text.slice(0, text.match(BUDGET_RE)!.index));
  return product ? { product, budget } : null;
}

/** The budget in a guide's title, if it has one. */
export function budgetOf(title: string): number | null {
  const m = title.match(BUDGET_RE);
  if (!m) return null;
  const budget = Math.round(Number(m[1].replace(/,/g, "")) * MULTIPLIER(m[2]));
  return budget >= MIN_BUDGET && budget <= MAX_BUDGET ? budget : null;
}

/** "best tab under 15000" says no more than its topic; "phones under 20000 for seniors" does. */
export const isPlainTopic = (title: string) => !!parseTopic(title) && /^[\s.]*$/.test(title.replace(BUDGET_RE, "\n").split("\n")[1]);

/** What to look for in a store when only the title is known. */
export const titleTopic = (title: string): TitleTopic => parseTopic(title) ?? { product: cleanProduct(title), budget: budgetOf(title) };

/** "The 10 best gaming phones in India" becomes "gaming phones". */
export function cleanProduct(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:the\s+)?(?:top\s+)?(?:\d+\s+)?(?:best|top)\s+/i, "")
    .replace(/\s+(?:in india|for india)$/i, "")
    .replace(/[\s,:;.–—-]+$/, "")
    .slice(0, 60)
    .trim();
}

export const topicTitle = (t: TitleTopic) => `Best ${t.product}${t.budget ? ` under ${formatBudget(t.budget)}` : ""}`;
export const topicSlug = (t: TitleTopic) => slugify(`best ${t.product}${t.budget ? ` under ${t.budget}` : ""}`);

/** The same for "gaming phone" and "Gaming Phones", so a topic is not written twice. */
export function topicKey(t: TitleTopic): string {
  const words = t.product
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .map((w) => {
      if (/(?:ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
      return w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
    })
    .map((w) => ({ mobile: "phone", smartphone: "phone", tab: "tablet", tv: "television" })[w] ?? w);
  return `${[...new Set(words)].sort().join(" ")}|${t.budget}`;
}

// ---------------------------------------------------------------- the budget inside generated text

const TOKEN = "THEGUIDEBUDGET";
/** "The X is priced under ₹20,000" is a claim about today's price, unlike "phones under ₹20,000". */
const PRICE_CLAIM = new RegExp(String.raw`\b(?:cost(?:s|ing)?|priced?|sells?|selling|retails?|available|comes? in|starts?)\b[^.!?\n]*${TOKEN}`, "i");

/**
 * Generated text may not contain prices, except for the guide's own budget.
 * `hide` swaps that phrase for a marker before the price check and `show` puts it back.
 */
export function budgetMask(budget: number | null) {
  if (!budget) return { hide: (s: string) => s, show: (s: string) => s };
  const phrase = new RegExp(LIMIT + NUMBER + NOT_MONEY, "gi");
  return {
    hide: (s: string) =>
      s
        .replace(phrase, (m, n: string, unit?: string) => (Math.round(Number(n.replace(/,/g, "")) * MULTIPLIER(unit)) === budget ? TOKEN : m))
        .split("\n")
        .map((line) =>
          line
            .split(/(?<=[.!?])\s+/)
            // Left as a price, so the price check removes the sentence.
            .map((x) => (PRICE_CLAIM.test(x) ? x.replaceAll(TOKEN, "₹1") : x))
            .join(" "),
        )
        .join("\n"),
    show: (s: string) => s.replace(new RegExp(`(^|[.!?]\\s+)?${TOKEN}`, "g"), (_, start?: string) => `${start ?? ""}${start !== undefined ? "Under" : "under"} ${formatBudget(budget)}`),
  };
}
