/** Text helpers for SEO checks and content validation (pure functions). */

export function wordCount(text: string | null | undefined): number {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Word n-gram shingles used for near-duplicate detection. */
export function shingles(text: string, n = 5): Set<string> {
  const words = normalizeText(text).split(" ").filter(Boolean);
  const set = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) set.add(words.slice(i, i + n).join(" "));
  return set;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Share of `text` shingles that also appear in `source` (0..1). */
export function containment(text: string, source: string, n = 6): number {
  const a = shingles(text, n);
  if (a.size === 0) return 0;
  const b = shingles(source, n);
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / a.size;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:-]+$/, "")}…`;
}

/** Strips simple markdown to plain text (for descriptions and schema). */
export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Phrases that suggest fabricated hands-on testing or fake social proof. */
export const PROHIBITED_CLAIM_PATTERNS: { re: RegExp; message: string }[] = [
  { re: /\b(we|i)\s+(tested|used|tried|reviewed)\b/i, message: "Claims hands-on testing (\"we tested\")." },
  { re: /\bin (our|my) (testing|tests|experience)\b/i, message: "Claims personal testing or experience." },
  { re: /\bafter (using|testing) (it|this)\b/i, message: "Claims personal use." },
  { re: /\b(customers|users|buyers|reviewers) (say|love|rave|report)\b/i, message: "Unverified customer sentiment." },
  { re: /\b\d(\.\d)?\s*(out of 5|\/5|stars?)\b/i, message: "Mentions a star rating." },
  { re: /\b(best|#1|number one|top) (selling|rated) (on amazon|in india)\b/i, message: "Unsupported best-seller claim." },
  { re: /\b(lowest|cheapest) price (ever|guaranteed)\b/i, message: "Unsupported price claim." },
  { re: /\b(hurry|limited time|only \d+ left|deal ends)\b/i, message: "Urgency/countdown language." },
  { re: /\bguaranteed\b/i, message: "Guarantee language." },
];

export function findProhibitedClaims(text: string): string[] {
  const out = new Set<string>();
  for (const p of PROHIBITED_CLAIM_PATTERNS) if (p.re.test(text)) out.add(p.message);
  return [...out];
}
