import { containment, findProhibitedClaims, PROHIBITED_CLAIM_PATTERNS } from "@/lib/seo/text";

/**
 * Post-generation validation. AI output is never trusted blindly:
 *  - sentences with prohibited claims (fake testing, ratings, urgency) are removed,
 *  - sentences that state numeric specs absent from the verified facts are removed,
 *  - prices are never allowed in generated text,
 *  - links are only kept when they point at known internal URLs,
 *  - copying from Amazon's feature bullets is flagged.
 */

const SPEC_RE =
  /\b\d+(?:[.,]\d+)?\s?(?:mah|hz|ghz|mhz|gb|tb|mb|mp|megapixels?|w|watts?|kw|kg|g|grams?|mm|cm|m|inch(?:es)?|"|hours?|hrs?|h|days?|v|volts?|l|litres?|liters?|ml|rpm|fps|nits|mbps|gbps|db|k|x|°c|cores?|bit)\b/gi;
const PRICE_RE = /(₹|rs\.?|inr|\$)\s?\d|(\d[\d,]*\s?(rupees|inr))/i;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/,/g, ".").replace(/inches/g, "inch").replace(/watts?/g, "w");

export function unverifiedSpecs(text: string, factsText: string): string[] {
  const facts = norm(factsText);
  const out = new Set<string>();
  for (const m of text.matchAll(SPEC_RE)) {
    const token = norm(m[0]);
    const numOnly = token.match(/^\d+(?:\.\d+)?/)?.[0] ?? token;
    if (!facts.includes(token) && !facts.includes(numOnly)) out.add(m[0].trim());
  }
  return [...out];
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?।])\s+(?=[^\s])/u);
}

export type CleanResult = { text: string; removed: string[] };

/** Removes sentences that make prohibited or unverifiable claims. Keeps markdown structure line by line. */
export function cleanProse(text: string, factsText: string): CleanResult {
  const removed: string[] = [];
  const lines = text.split("\n").map((line) => {
    if (/^\s*#{1,6}\s/.test(line) || !line.trim()) return line;
    const kept = splitSentences(line).filter((s) => {
      const bad =
        PROHIBITED_CLAIM_PATTERNS.some((p) => p.re.test(s)) || PRICE_RE.test(s) || unverifiedSpecs(s, factsText).length > 0;
      if (bad) removed.push(s.trim());
      return !bad;
    });
    return kept.join(" ");
  });
  return { text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), removed };
}

export function cleanList(items: string[], factsText: string, max = 12): CleanResult & { items: string[] } {
  const removed: string[] = [];
  const out = items
    // Strip list markers ("- ", "• ", "1. ", "2) ") but never leading numbers such as "5000 mAh".
    .map((i) => i.replace(/^\s*(?:[-*•]+|\d{1,2}[.)])\s+/, "").trim())
    .filter((i) => {
      if (!i) return false;
      const bad = findProhibitedClaims(i).length > 0 || PRICE_RE.test(i) || unverifiedSpecs(i, factsText).length > 0;
      if (bad) removed.push(i);
      return !bad;
    });
  return { items: [...new Set(out)].slice(0, max), removed, text: "" };
}

/** Keeps markdown links only when the target is in the allow-list of internal URLs. */
export function filterLinks(markdown: string, allowed: Set<string>): { text: string; dropped: string[] } {
  const dropped: string[] = [];
  const text = markdown.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
    if (allowed.has(href)) return `[${label}](${href})`;
    dropped.push(href);
    return label;
  });
  return { text, dropped };
}

export function copyWarning(text: string, sourceFeatures: string[]): string | null {
  if (!sourceFeatures.length || !text) return null;
  const c = containment(text, sourceFeatures.join("\n"));
  return c > 0.25 ? `About ${Math.round(c * 100)}% of the overview closely matches Amazon's feature bullets.` : null;
}
