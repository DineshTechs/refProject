import "server-only";
import type { Prisma } from "@prisma/client";
import { applyGeneratedContent, generateProductContent, type ProductSection } from "@/lib/ai/product-content";
import { db } from "@/lib/db";
import { revalidatePublic, runProductSeo } from "@/lib/products/service";
import { applySeoFixes } from "@/lib/seo/apply-autofix";
import { verifyCategory } from "@/lib/categories/verify";
import type { AutofixAdvice } from "@/lib/seo/autofix";
import type { SeoIssue } from "@/lib/seo/score";
import { stripMarkdown, wordCount } from "@/lib/seo/text";

const SECTION_LABEL: Partial<Record<ProductSection, string>> = {
  shortDescription: "Short description",
  overview: "Overview",
  highlights: "Highlights",
  faqs: "FAQs",
  prosCons: "Pros and cons",
  seo: "Search title and description",
  benefits: "Benefits",
  useCases: "Best suited for",
  relatedSearchTerms: "Related searches",
};

/** Overview problems that only new text solves. */
const REWRITE = new Set(["near_duplicate", "copied_source", "partly_copied", "prohibited_claim"]);

/** Which parts the AI writer should write (again) for a product, given what the fixes could not solve. */
export function sectionsToWrite(
  advice: AutofixAdvice[],
  issues: Pick<SeoIssue, "code">[],
  empty: { benefits?: boolean; useCases?: boolean; relatedSearchTerms?: boolean } = {},
): ProductSection[] {
  const sections = new Set<ProductSection>(advice.flatMap((a) => (a.section ? [a.section] : [])));
  // Lists the page shows but the score does not count: written when empty, so nothing on the page is left blank.
  if (empty.benefits) sections.add("benefits");
  if (empty.useCases) sections.add("useCases");
  if (empty.relatedSearchTerms) sections.add("relatedSearchTerms");
  if (issues.some((i) => REWRITE.has(i.code))) sections.add("overview");
  // Without a short description the search description was only made from the product's name.
  if (sections.has("shortDescription")) sections.add("seo");
  return [...sections];
}

/**
 * Does for one product what the editor's "Fix SEO automatically" and "Write"
 * buttons do, without anyone pressing them: the safe fixes, then one round of
 * writing for the parts that are thin or missing. `mayWrite` is asked before
 * the AI is used. Returns what changed; what stays open is in the SEO report.
 */
export async function completeProductSeo(productId: string, mayWrite: () => Promise<void>): Promise<{ fixed: string[]; problem: string | null }> {
  const category = await verifyCategory(productId).catch(() => null);
  const { changes, advice } = await applySeoFixes(productId);
  const fixed = [...(category ? [category] : []), ...changes];
  const { issues } = await runProductSeo(productId);
  const lists = await db.product.findUniqueOrThrow({ where: { id: productId }, select: { benefits: true, useCases: true, relatedSearchTerms: true } });
  const sections = sectionsToWrite(advice, issues, {
    benefits: !lists.benefits.length,
    useCases: !lists.useCases.length,
    relatedSearchTerms: !lists.relatedSearchTerms.length,
  });
  if (!sections.length) return { fixed, problem: null };
  try {
    await mayWrite();
    const { values, model, usage, warnings } = await generateProductContent(productId, sections);
    const old = await db.product.findUniqueOrThrow({ where: { id: productId }, select: { overview: true, pros: true, cons: true, slug: true, status: true } });
    const rewrite = issues.some((i) => REWRITE.has(i.code));
    const words = (s?: string | null) => wordCount(stripMarkdown(s ?? ""));
    // A new text that is no longer than the thin one it replaces is no gain.
    if (values.overview !== undefined && words(values.overview) <= (rewrite ? 0 : words(old.overview))) delete values.overview;
    for (const k of ["highlights", "pros", "cons", "faqs", "benefits", "useCases", "relatedSearchTerms"] as const) if (!values[k]?.length) delete values[k];
    // Lists that already had entries are kept as the person or an earlier import wrote them.
    if (lists.benefits.length) delete values.benefits;
    if (lists.useCases.length) delete values.useCases;
    if (lists.relatedSearchTerms.length) delete values.relatedSearchTerms;
    // Only the missing one of the two lists is filled in.
    if (old.pros.length) delete values.pros;
    if (old.cons.length) delete values.cons;
    await applyGeneratedContent(productId, values);
    await db.aIContentJob.create({
      data: { kind: "product_sections", sections, status: "COMPLETED", productId, model, promptTokens: usage.prompt, completionTokens: usage.completion, validation: { warnings } as Prisma.InputJsonValue, finishedAt: new Date() },
    });
    const has = { shortDescription: values.shortDescription, overview: values.overview, highlights: values.highlights, faqs: values.faqs, prosCons: values.pros ?? values.cons, seo: values.metaDescription, benefits: values.benefits, useCases: values.useCases, relatedSearchTerms: values.relatedSearchTerms } as Partial<Record<ProductSection, unknown>>;
    fixed.push(...sections.filter((s) => has[s]).map((s) => `${SECTION_LABEL[s] ?? s} written`));
    // The new texts can need the same small fixes. This also gives the final score.
    fixed.push(...(await applySeoFixes(productId)).changes);
    if (old.status === "PUBLISHED") revalidatePublic(old.slug);
    return { fixed: [...new Set(fixed)], problem: null };
  } catch (e) {
    return { fixed, problem: (e as Error).message };
  }
}
