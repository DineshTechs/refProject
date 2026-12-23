import "server-only";
import { db } from "@/lib/db";
import { AIError, generateJson, getAIContext } from "@/lib/ai/client";
import { buildFacts } from "@/lib/ai/product-content";
import { cleanList, cleanProse, filterLinks } from "@/lib/ai/validate";
import { truncate } from "@/lib/seo/text";
import { budgetMask, budgetOf, formatBudget } from "@/lib/guides/topic";
import type { Faq } from "@/lib/products/schema";

/**
 * AI generation for buying guides and comparisons. Like product content, the
 * model only sees verified facts for the selected products, and the output is
 * validated (unverified specs, prices, fake testing and ratings are removed).
 */

const str = { type: "string" };
const faqArr = {
  type: "array",
  items: { type: "object", properties: { question: str, answer: str }, required: ["question", "answer"], additionalProperties: false },
};

const LANG = (code: string) => (code === "hi" ? "Hindi (Devanagari script; keep brand and model names in English)" : "English (Indian English spelling)");

const RULES = [
  "STRICT RULES:",
  "1. Use ONLY the verified facts given for each product. Never invent specifications, numbers, prices, discounts, ratings, rankings, sales figures or availability.",
  "2. Never claim anyone tested, used or reviewed the products. No testimonials, customer opinions or star ratings.",
  "3. Do not mention prices, deals or discounts.",
  "4. No unsupported superlatives ('best', 'No.1', 'top-rated') and no urgency language. Frame choices as 'a good fit for', 'worth considering if'.",
  "5. Where facts are missing, tell the reader what to check instead of guessing.",
  "6. Write naturally for people, not search engines.",
].join("\n");

async function productFacts(productIds: string[]) {
  const blocks: { id: string; title: string; slug: string; facts: string }[] = [];
  for (const id of productIds) {
    const { product, factsText, factCount } = await buildFacts(id);
    if (factCount < 2 && !product.shortDescription) continue;
    blocks.push({ id, title: product.title, slug: product.slug, facts: factsText });
  }
  return blocks;
}

export type GuideGenerated = {
  intro: string;
  howToChoose: string;
  body: string;
  items: { productId: string; label: string; summary: string }[];
  faqs: Faq[];
  metaTitle: string;
  metaDescription: string;
};

export async function generateGuideContent(opts: {
  title: string;
  productIds: string[];
  categoryId?: string | null;
  focus?: string;
  language?: string;
  kind?: "BUYING" | "GIFT";
  giftType?: "RECIPIENT" | "OCCASION" | "INTEREST" | null;
}): Promise<{ values: GuideGenerated; warnings: string[]; usage: { prompt: number; completion: number }; model: string }> {
  const ctx = await getAIContext();
  const gift = opts.kind === "GIFT";
  const products = await productFacts(opts.productIds);
  if (products.length < 2) {
    throw new AIError(`A ${gift ? "gift page" : "buying guide"} needs at least 2 products with verified information (Amazon API data or verified specifications).`);
  }
  const category = opts.categoryId ? await db.category.findUnique({ where: { id: opts.categoryId }, select: { name: true, slug: true } }) : null;
  const budget = budgetOf(opts.title);
  const mask = budgetMask(budget);
  const allFacts = products.map((p) => p.facts).join("\n");
  const links = [
    ...products.map((p) => ({ title: p.title, url: `/product/${p.slug}` })),
    ...(category ? [{ title: category.name, url: `/category/${category.slug}` }] : []),
  ];

  const system = [
    gift
      ? "You are a senior editor writing gift idea pages for shoppers in India. Help readers pick a thoughtful gift; stay warm but factual."
      : "You are a senior editor writing buying guides for shoppers in India.",
    `Writing style: ${ctx.settings.writingStyle}`,
    `Write in ${LANG(opts.language ?? ctx.settings.language)}.`,
    RULES,
    budget
      ? `Exception to rule 3: name the guide's budget, always as "under ${formatBudget(budget)}", in the intro and the meta description. Never say that a particular product costs less than it, because prices change; remind readers once to check the current price.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const giftAngle =
    opts.giftType === "OCCASION" ? "an occasion" : opts.giftType === "INTEREST" ? "people with a particular interest" : "a type of recipient";
  const user = [
    `${gift ? "GIFT PAGE" : "GUIDE"} TITLE: ${opts.title}`,
    gift ? `This page suggests gifts for ${giftAngle}, as named in the title.` : "",
    category ? `CATEGORY: ${category.name}` : "",
    opts.focus ? `EDITOR'S FOCUS: ${opts.focus}` : "",
    "\nPRODUCTS (verified facts only):",
    ...products.map((p, i) => `\n### Product ${i + 1} (productId: ${p.id})\nPage title: ${p.title}\n${p.facts}`),
    `\nINTERNAL PAGES you may link to with Markdown links (exact URLs only):\n${links.map((l) => `- ${l.title}: ${l.url}`).join("\n")}`,
    "\nProduce:",
    ...(gift
      ? [
          "- intro: 2-3 short paragraphs (80-140 words) on who or what occasion these gift ideas are for and how the page is organised. No claims of testing.",
          "- howToChoose: Markdown 'gift tips' with 3-6 '## ' subheadings on choosing a gift for this person or occasion (their interests, practicality, personalisation, gift wrapping, checking delivery dates and return policy on Amazon). General advice only. 300-600 words.",
          "- body: Markdown with one '## ' section per product (use the page title as heading) explaining why it can make a good gift for this reader, based only on the verified facts. 80-150 words each.",
          "- items: one entry per product, same productId values as given. label = short 'for the …' label (max 40 chars, e.g. 'For the home cook'; no superlatives). summary = 1-2 sentences.",
          "- faqs: 4-6 gift-shopper questions answered from general guidance or the verified facts. Do not promise delivery dates.",
        ]
      : [
          "- intro: 2-3 short paragraphs (80-140 words) on who this guide is for and how it is organised. No claims of testing.",
          "- howToChoose: Markdown with 3-6 '## ' subheadings explaining the factors that matter for this kind of product, using only general buying advice and the verified facts. 300-600 words.",
          "- body: Markdown with one '## ' section per product (use the page title as heading) explaining what the verified facts mean and who it suits. 80-150 words each.",
          "- items: one entry per product, same productId values as given. label = short 'good fit for' label (max 40 chars, no superlatives). summary = 1-2 sentences.",
          "- faqs: 4-6 shopper questions answered from general guidance or the verified facts.",
        ]),
    "- metaTitle: 45-60 characters. metaDescription: 130-155 characters.",
  ]
    .filter(Boolean)
    .join("\n");

  const jsonSchema = {
    type: "object",
    properties: {
      intro: str,
      howToChoose: str,
      body: str,
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { productId: str, label: str, summary: str },
          required: ["productId", "label", "summary"],
          additionalProperties: false,
        },
      },
      faqs: faqArr,
      metaTitle: str,
      metaDescription: str,
    },
    required: ["intro", "howToChoose", "body", "items", "faqs", "metaTitle", "metaDescription"],
    additionalProperties: false,
  };

  const { data, usage, model } = await generateJson<GuideGenerated>({
    ctx,
    operation: "guide_content",
    system,
    user,
    schemaName: "guide_content",
    jsonSchema,
  });

  const warnings: string[] = [];
  const allowed = new Set(links.map((l) => l.url));
  const clean = (text: string) => {
    const c = cleanProse(mask.hide(text), allFacts);
    return { ...c, text: mask.show(c.text) };
  };
  const prose = (label: string, text: string) => {
    const c = clean(text.replace(/^#\s/gm, "## "));
    if (c.removed.length) warnings.push(`${label}: removed ${c.removed.length} unverifiable or non-compliant statement(s).`);
    const l = filterLinks(c.text, allowed);
    if (l.dropped.length) warnings.push(`${label}: dropped ${l.dropped.length} link(s) to unknown pages.`);
    return l.text;
  };
  const known = new Set(products.map((p) => p.id));
  const items = data.items
    .filter((it) => known.has(it.productId))
    .map((it) => {
      const label = cleanList([it.label], allFacts, 1).items[0] ?? "";
      return { productId: it.productId, label: truncate(label, 40), summary: clean(it.summary).text };
    });
  const faqs = data.faqs
    .map((q) => ({ question: q.question.trim(), answer: clean(q.answer).text }))
    .filter((q) => q.question && q.answer.length > 10);
  if (faqs.length < data.faqs.length) warnings.push("FAQs: removed answers with unverifiable claims.");

  return {
    values: {
      intro: prose("Intro", data.intro),
      howToChoose: prose(gift ? "Gift tips" : "How to choose", data.howToChoose),
      body: prose("Product sections", data.body),
      items,
      faqs: faqs.slice(0, 8),
      // People search for the budget, so a budget guide's title keeps it.
      metaTitle: truncate(budget && budgetOf(data.metaTitle) !== budget ? opts.title : data.metaTitle.trim(), 65),
      metaDescription: truncate(clean(data.metaDescription).text, 160),
    },
    warnings,
    usage,
    model,
  };
}

export type ComparisonGenerated = { title: string; summary: string; verdict: string; metaTitle: string; metaDescription: string };

export async function generateComparisonContent(productIds: string[]) {
  const ctx = await getAIContext();
  const products = await productFacts(productIds);
  if (products.length < 2) throw new AIError("A comparison needs at least 2 products with verified information.");
  const allFacts = products.map((p) => p.facts).join("\n");
  const system = [
    "You are an editor writing neutral product comparisons for shoppers in India.",
    `Write in ${LANG(ctx.settings.language)}.`,
    RULES,
    "Do not declare an overall winner unless the verified facts make one product clearly better for a stated need; prefer 'choose A if…, choose B if…'.",
  ].join("\n");
  const user = [
    "PRODUCTS (verified facts only):",
    ...products.map((p, i) => `\n### Product ${i + 1}\nPage title: ${p.title}\n${p.facts}`),
    "\nProduce:",
    "- title: comparison page title like 'A vs B' using short product names (max 90 chars).",
    "- summary: 2 paragraphs (80-140 words) on the key differences shown by the verified facts.",
    "- verdict: Markdown, one short paragraph per product starting with '**Choose <short name> if** …'.",
    "- metaTitle: 45-60 characters. metaDescription: 130-155 characters.",
  ].join("\n");
  const { data, usage, model } = await generateJson<ComparisonGenerated>({
    ctx,
    operation: "comparison_content",
    system,
    user,
    schemaName: "comparison_content",
    jsonSchema: {
      type: "object",
      properties: { title: str, summary: str, verdict: str, metaTitle: str, metaDescription: str },
      required: ["title", "summary", "verdict", "metaTitle", "metaDescription"],
      additionalProperties: false,
    },
  });
  const warnings: string[] = [];
  const s = cleanProse(data.summary, allFacts);
  const v = cleanProse(data.verdict, allFacts);
  if (s.removed.length + v.removed.length) warnings.push(`Removed ${s.removed.length + v.removed.length} unverifiable or non-compliant statement(s).`);
  return {
    values: {
      title: truncate(data.title.trim(), 120),
      summary: s.text,
      verdict: v.text,
      metaTitle: truncate(data.metaTitle.trim(), 65),
      metaDescription: truncate(cleanProse(data.metaDescription, allFacts).text, 160),
    },
    warnings,
    usage,
    model,
  };
}
