/**
 * Builds /llms.txt: a short, plain Markdown guide to the site for AI assistants
 * and answer engines (https://llmstxt.org). It lists only published, indexable
 * pages and points to the canonical HTML pages, so it can never disagree with them.
 */

export type LlmsLink = { title: string; url: string; note?: string | null };
export type LlmsInput = {
  siteName: string;
  summary: string;
  facts: string[];
  sections: { title: string; links: LlmsLink[] }[];
};

const oneLine = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_>`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Flattens Markdown to one line and trims it to max characters on a word boundary. */
export function clip(s: string | null | undefined, max = 140, ellipsis = "…") {
  if (!s) return "";
  const t = oneLine(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[,;:.\-–|\s]+$/, "")}${ellipsis}`;
}

export function buildLlmsTxt(input: LlmsInput) {
  const out: string[] = [`# ${oneLine(input.siteName)}`, "", `> ${clip(input.summary, 300)}`, ""];
  for (const f of input.facts) out.push(`- ${oneLine(f)}`);
  for (const sec of input.sections) {
    if (!sec.links.length) continue;
    out.push("", `## ${oneLine(sec.title)}`, "");
    for (const l of sec.links) {
      const note = clip(l.note);
      out.push(`- [${oneLine(l.title).replace(/[[\]]/g, "")}](${l.url})${note ? `: ${note}` : ""}`);
    }
  }
  return out.join("\n") + "\n";
}
