import "server-only";
import { answeredFaqs, plainSource, splitCons } from "@/lib/content/listing-gaps";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { STORE_LABEL, storeOfMarketplace } from "@/lib/affiliate/ids";
import { generateJson, getAIContext, AIError } from "@/lib/ai/client";
import { cleanList, cleanProse, copyWarning, filterLinks } from "@/lib/ai/validate";
import { truncate } from "@/lib/seo/text";
import type { Faq } from "@/lib/products/schema";
import { guidePath } from "@/lib/content/guide-path";
import type { Prisma } from "@prisma/client";

export const PRODUCT_SECTIONS = [
  "titles",
  "shortDescription",
  "overview",
  "highlights",
  "benefits",
  "useCases",
  "prosCons",
  "faqs",
  "relatedSearchTerms",
  "imageAlt",
  "taxonomy",
  "seo",
] as const;
export type ProductSection = (typeof PRODUCT_SECTIONS)[number];

type GeneratedFull = {
  title: string;
  seoTitle: string;
  metaDescription: string;
  ogTitle: string;
  ogDescription: string;
  focusKeyword: string;
  shortDescription: string;
  overview: string;
  highlights: string[];
  benefits: string[];
  useCases: string[];
  pros: string[];
  cons: string[];
  faqs: Faq[];
  relatedSearchTerms: string[];
  imageAltTexts: string[];
  suggestedCategory: string;
  tags: string[];
};

const str = { type: "string" };
const strArr = { type: "array", items: str };
const FIELD_SCHEMAS: Record<keyof GeneratedFull, object> = {
  title: str,
  seoTitle: str,
  metaDescription: str,
  ogTitle: str,
  ogDescription: str,
  focusKeyword: str,
  shortDescription: str,
  overview: str,
  highlights: strArr,
  benefits: strArr,
  useCases: strArr,
  pros: strArr,
  cons: strArr,
  faqs: {
    type: "array",
    items: { type: "object", properties: { question: str, answer: str }, required: ["question", "answer"], additionalProperties: false },
  },
  relatedSearchTerms: strArr,
  imageAltTexts: strArr,
  suggestedCategory: str,
  tags: strArr,
};

const SECTION_FIELDS: Record<ProductSection, (keyof GeneratedFull)[]> = {
  titles: ["title"],
  shortDescription: ["shortDescription"],
  overview: ["overview"],
  highlights: ["highlights"],
  benefits: ["benefits"],
  useCases: ["useCases"],
  prosCons: ["pros", "cons"],
  faqs: ["faqs"],
  relatedSearchTerms: ["relatedSearchTerms"],
  imageAlt: ["imageAltTexts"],
  taxonomy: ["suggestedCategory", "tags"],
  seo: ["seoTitle", "metaDescription", "ogTitle", "ogDescription", "focusKeyword"],
};

const LENGTH_WORDS = { short: "250-350", standard: "450-650", long: "800-1100" } as const;

const FIELD_GUIDE: Record<keyof GeneratedFull, string> = {
  title: "Clear product page H1 (max 90 chars): brand + model + key differentiator. Not a copy of Amazon's long title.",
  seoTitle: "SEO title, 45-60 characters: brand + model + product type, includes the main search phrase.",
  metaDescription: "Meta description, 130-155 characters: who it suits plus one concrete verified spec. No hype, no prices.",
  ogTitle: "Social share title, max 70 characters.",
  ogDescription: "Social share description, max 180 characters.",
  focusKeyword: "The main search phrase people in India would use for this product (2-5 words).",
  shortDescription: "2-3 sentence introduction (40-70 words). The first sentence states what it is and who it suits, so it works as a stand-alone answer.",
  overview:
    "Detailed overview in Markdown with 3-5 '## ' subheadings (never '# '). Explain what the verified features mean in practice, who should consider it and what to check before buying.",
  highlights: "4-6 key highlights, each a short phrase grounded in a verified fact.",
  benefits: "3-5 practical benefits (what the verified features let the buyer do).",
  useCases: "3-5 suitable use cases / buyer types.",
  pros: "2-5 pros strictly supported by the verified facts. Empty array if facts are insufficient.",
  cons: "1-4 real drawbacks of the product that follow from the verified facts (e.g. low RAM, small capacity, short warranty). Information missing from the facts is NOT a drawback: never list it here. Empty array if not supported. Never invent defects.",
  faqs: "4-6 FAQs a shopper would ask. Answer only from verified facts, and leave out questions they do not answer. Start with a direct one-sentence answer, then add detail; 2-4 sentences, under 80 words each.",
  relatedSearchTerms: "6-10 related search phrases (no brand stuffing).",
  imageAltTexts: "One concise descriptive alt text per image, in the same order as the images listed.",
  suggestedCategory: "Exactly one category name chosen from the provided category list.",
  tags: "4-8 short lowercase tags.",
};

export async function buildFacts(productId: string) {
  const p = await db.product.findUniqueOrThrow({
    where: { id: productId },
    include: {
      specifications: { where: { verified: true }, orderBy: { position: "asc" } },
      images: { orderBy: { position: "asc" } },
      primaryCategory: { select: { name: true } },
    },
  });
  const store = STORE_LABEL[storeOfMarketplace(p.marketplace)];
  const lines = [
    store === "Amazon" ? `ASIN: ${p.asin}` : `${store} product id: ${p.asin}`,
    p.sourceTitle ? `${store} listing title: ${p.sourceTitle}` : `Product name (entered by editor): ${p.title}`,
    p.brand ? `Brand: ${p.brand}` : null,
    p.manufacturer ? `Manufacturer: ${p.manufacturer}` : null,
    p.model ? `Model: ${p.model}` : null,
    p.primaryCategory ? `Current category: ${p.primaryCategory.name}` : null,
    p.sourceFeatures.length ? `Feature bullets from the ${store} listing (paraphrase, never copy):\n${p.sourceFeatures.map((f) => `- ${f}`).join("\n")}` : null,
    p.specifications.length ? `Verified specifications:\n${p.specifications.map((s) => `- ${s.name}: ${s.value}`).join("\n")}` : null,
    p.dataSource === "MANUAL" && p.shortDescription ? `Editor-provided description: ${p.shortDescription}` : null,
  ].filter(Boolean);
  const factsText = lines.join("\n");
  const factCount = p.sourceFeatures.length + p.specifications.length + (p.brand ? 1 : 0);
  return { product: p, factsText, factCount };
}

async function internalLinkTargets(productId: string, categoryId: string | null) {
  const [products, guides, cats] = await Promise.all([
    db.product.findMany({
      where: { status: "PUBLISHED", id: { not: productId }, ...(categoryId ? { primaryCategoryId: categoryId } : {}) },
      select: { title: true, slug: true },
      take: 12,
      orderBy: { publishedAt: "desc" },
    }),
    db.buyingGuide.findMany({ where: { status: "PUBLISHED" }, select: { title: true, slug: true, kind: true }, take: 8, orderBy: { publishedAt: "desc" } }),
    db.category.findMany({ where: { isActive: true }, select: { name: true, slug: true } }),
  ]);
  return [
    ...products.map((p) => ({ title: p.title, url: `/product/${p.slug}` })),
    ...guides.map((g) => ({ title: g.title, url: guidePath(g) })),
    ...cats.map((c) => ({ title: c.name, url: `/category/${c.slug}` })),
  ];
}

export type GenerateResult = {
  values: Partial<GeneratedFull>;
  warnings: string[];
  usage: { prompt: number; completion: number };
  model: string;
};

/**
 * Generates editorial content for a product from verified facts only.
 * Returns validated values; callers decide whether to persist them.
 */
export async function generateProductContent(productId: string, sections: ProductSection[] | "all"): Promise<GenerateResult> {
  const ctx = await getAIContext();
  const { product, factsText, factCount } = await buildFacts(productId);
  if (factCount < 2 && !product.shortDescription) {
    throw new AIError(
      "Not enough verified product information to write accurate content. Add features/specifications (or connect the Amazon API) first.",
    );
  }
  const fields = sections === "all" ? (Object.keys(FIELD_SCHEMAS) as (keyof GeneratedFull)[]) : [...new Set(sections.flatMap((s) => SECTION_FIELDS[s]))];
  const categories = await db.category.findMany({ where: { isActive: true }, select: { name: true } });
  const links = fields.includes("overview") ? await internalLinkTargets(productId, product.primaryCategoryId) : [];
  const recentOpenings = fields.includes("overview")
    ? (
        await db.product.findMany({
          where: { id: { not: productId }, overview: { not: null } },
          select: { overview: true },
          orderBy: { updatedAt: "desc" },
          take: 5,
        })
      )
        .map((o) => o.overview!.replace(/^#+.*$/gm, "").trim().split(/(?<=[.!?])\s/)[0])
        .filter(Boolean)
    : [];

  const s = ctx.settings;
  const lang = s.language === "hi" || product.language === "hi" ? "Hindi (Devanagari script; keep brand and model names in English)" : "English (Indian English spelling)";
  const system = [
    "You are a senior e-commerce editor writing product research pages for shoppers in India.",
    `Writing style: ${s.writingStyle}`,
    `Write in ${lang}.`,
    "STRICT RULES:",
    "1. Use ONLY the verified facts provided. Never invent specifications, numbers, features, materials, compatibility, warranty terms, prices, discounts, ratings, rankings or availability.",
    "2. Never claim you or anyone tested, used, reviewed or held the product. No personal experiences, no testimonials, no customer opinions, no star ratings.",
    "3. Do not mention prices, offers, discounts or deals at all (prices change; they are shown separately with a timestamp).",
    "4. Do not copy the Amazon feature bullets; explain them in fresh words.",
    "5. No unsupported superiority claims ('best', 'No.1', 'unbeatable') and no urgency language.",
    "6. Clearly separate facts from opinion: phrase editorial judgement as 'may suit', 'worth considering if', etc.",
    "7. Write naturally for humans; avoid keyword stuffing and generic filler. Vary sentence structure.",
    "8. If information is missing, say what the buyer should verify instead of guessing. Never write 'verified facts', 'provided facts' or similar: readers do not know them. Say 'the listing' instead.",
  ].join("\n");

  const user = [
    "VERIFIED FACTS:",
    factsText,
    product.images.length ? `\nIMAGES (in order): ${product.images.map((_, i) => `image ${i + 1}`).join(", ")}` : "",
    `\nAVAILABLE CATEGORIES: ${categories.map((c) => c.name).join(", ")}`,
    links.length
      ? `\nINTERNAL PAGES you may link to inside the overview using Markdown links (use at most 3, only if genuinely relevant, exact URLs only):\n${links.map((l) => `- ${l.title}: ${l.url}`).join("\n")}`
      : "",
    recentOpenings.length ? `\nOther pages on this site begin like this; do NOT reuse these openings or structures:\n${recentOpenings.map((o) => `- "${truncate(o, 120)}"`).join("\n")}` : "",
    `\nTarget overview length: ${LENGTH_WORDS[s.contentLength]} words.`,
    "\nProduce these fields:",
    ...fields.map((f) => `- ${f}: ${FIELD_GUIDE[f]}`),
  ].join("\n");

  const jsonSchema = {
    type: "object",
    properties: Object.fromEntries(fields.map((f) => [f, FIELD_SCHEMAS[f]])),
    required: fields,
    additionalProperties: false,
  };

  const { data, usage, model } = await generateJson<Partial<GeneratedFull>>({
    ctx,
    operation: "product_content",
    system,
    user,
    schemaName: "product_content",
    jsonSchema,
  });

  // ---- Validation -----------------------------------------------------------
  const warnings: string[] = [];
  const out: Partial<GeneratedFull> = {};
  const allowedLinks = new Set(links.map((l) => l.url));
  const note = (label: string, removed: string[]) => {
    if (removed.length) warnings.push(`${label}: removed ${removed.length} unverifiable or non-compliant statement(s).`);
  };

  for (const f of fields) {
    const v = data[f];
    if (v === undefined) continue;
    switch (f) {
      case "overview": {
        const cleaned = cleanProse(String(v).replace(/^#\s/gm, "## "), factsText);
        const linked = filterLinks(cleaned.text, allowedLinks);
        note("Overview", cleaned.removed);
        if (linked.dropped.length) warnings.push(`Overview: dropped ${linked.dropped.length} link(s) to unknown pages.`);
        const copy = copyWarning(linked.text, product.sourceFeatures);
        if (copy) warnings.push(copy);
        out.overview = plainSource(linked.text);
        break;
      }
      case "shortDescription": {
        const cleaned = cleanProse(String(v), factsText);
        note("Short description", cleaned.removed);
        out.shortDescription = plainSource(cleaned.text);
        break;
      }
      case "highlights":
      case "benefits":
      case "useCases":
      case "pros":
      case "cons":
      case "relatedSearchTerms":
      case "tags": {
        const r = cleanList(v as string[], factsText, f === "relatedSearchTerms" ? 12 : 8);
        note(f, r.removed);
        out[f] = f === "tags" ? r.items.map((t) => t.toLowerCase()) : f === "cons" ? splitCons(r.items).cons : r.items;
        break;
      }
      case "faqs": {
        const faqs = (v as Faq[])
          .map((q) => ({ question: q.question.trim(), answer: cleanProse(q.answer, factsText).text }))
          .filter((q) => q.question && q.answer.length > 10)
          .map((q) => ({ ...q, answer: plainSource(q.answer) }));
        if (faqs.length < (v as Faq[]).length) warnings.push("FAQs: removed answers with unverifiable claims.");
        out.faqs = answeredFaqs(faqs).slice(0, 8);
        break;
      }
      case "imageAltTexts":
        out.imageAltTexts = (v as string[]).map((a) => truncate(a.trim(), 125));
        break;
      case "title":
        out.title = truncate(String(v).trim(), 120);
        break;
      case "seoTitle":
        out.seoTitle = truncate(String(v).trim(), 65);
        break;
      case "metaDescription":
        out.metaDescription = truncate(cleanProse(String(v), factsText).text, 160);
        break;
      case "ogTitle":
        out.ogTitle = truncate(String(v).trim(), 70);
        break;
      case "ogDescription":
        out.ogDescription = truncate(cleanProse(String(v), factsText).text, 200);
        break;
      default:
        (out as Record<string, unknown>)[f] = typeof v === "string" ? v.trim() : v;
    }
  }
  return { values: out, warnings, usage, model };
}

/** Persists generated content onto a product (used by the import pipeline). */
import { verifyCategory } from "@/lib/categories/verify";
import { autoAccent } from "@/lib/accent-auto";

export async function applyGeneratedContent(productId: string, g: Partial<GeneratedFull>) {
  const p = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { images: { orderBy: { position: "asc" } } } });
  let primaryCategoryId = p.primaryCategoryId;
  if (!primaryCategoryId && g.suggestedCategory) {
    const cat = await db.category.findFirst({ where: { name: { equals: g.suggestedCategory, mode: "insensitive" } } });
    if (cat) primaryCategoryId = cat.id;
  }
  const { slugify } = await import("@/lib/slug");
  const tags = await Promise.all(
    (g.tags ?? []).map((name) => {
      const slug = slugify(name);
      return slug ? db.tag.upsert({ where: { slug }, create: { name, slug }, update: {} }) : null;
    }),
  );

  await db.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: productId },
      data: {
        ...(g.title ? { title: g.title } : {}),
        ...(g.shortDescription ? { shortDescription: g.shortDescription } : {}),
        ...(g.overview ? { overview: g.overview } : {}),
        ...(g.highlights ? { highlights: g.highlights } : {}),
        ...(g.benefits ? { benefits: g.benefits } : {}),
        ...(g.useCases ? { useCases: g.useCases } : {}),
        ...(g.pros ? { pros: g.pros } : {}),
        ...(g.cons ? { cons: g.cons } : {}),
        ...(g.faqs ? { faqs: g.faqs as unknown as Prisma.InputJsonValue } : {}),
        ...(g.relatedSearchTerms ? { relatedSearchTerms: g.relatedSearchTerms } : {}),
        primaryCategoryId,
        contentGeneratedAt: new Date(),
        ...(tags.length ? { tags: { connect: tags.filter(Boolean).map((t) => ({ id: t!.id })) } } : {}),
      },
    });
    if (primaryCategoryId) {
      await tx.productCategory.upsert({
        where: { productId_categoryId: { productId, categoryId: primaryCategoryId } },
        create: { productId, categoryId: primaryCategoryId },
        update: {},
      });
    }
    if (g.imageAltTexts?.length) {
      for (const [i, img] of p.images.entries()) {
        const alt = g.imageAltTexts[i];
        if (alt && !img.alt) await tx.productImage.update({ where: { id: img.id }, data: { alt } });
      }
    }
    if (g.seoTitle || g.metaDescription) {
      const seo = {
        metaTitle: g.seoTitle ?? null,
        metaDescription: g.metaDescription ?? null,
        ogTitle: g.ogTitle ?? null,
        ogDescription: g.ogDescription ?? null,
        focusKeyword: g.focusKeyword ?? null,
        keywords: g.relatedSearchTerms?.slice(0, 8) ?? [],
      };
      await tx.productSeo.upsert({ where: { productId }, create: { productId, ...seo }, update: seo });
    }
  });
  // Every import that writes content passes here: check the category the import picked by matching words.
  await verifyCategory(productId).catch((e) => console.error(`[category] ${productId}`, e));
  // New products get their page color right away instead of at the next hourly run.
  await autoAccent(productId).catch((e) => console.error(`[accent] ${productId}`, e));
}

/** Converts generated values into product-editor form fields (for section regeneration). */
export function toEditorValues(g: Partial<GeneratedFull>, images: { url: string; alt: string; isPrimary: boolean; source: string; id?: string }[]) {
  const values: Record<string, unknown> = {};
  for (const k of ["title", "shortDescription", "overview", "highlights", "benefits", "useCases", "pros", "cons", "faqs", "relatedSearchTerms", "tags"] as const) {
    if (g[k] !== undefined) values[k] = g[k];
  }
  const seo: Record<string, unknown> = {};
  if (g.seoTitle !== undefined) seo.metaTitle = g.seoTitle;
  if (g.metaDescription !== undefined) seo.metaDescription = g.metaDescription;
  if (g.ogTitle !== undefined) seo.ogTitle = g.ogTitle;
  if (g.ogDescription !== undefined) seo.ogDescription = g.ogDescription;
  if (g.focusKeyword !== undefined) seo.focusKeyword = g.focusKeyword;
  if (Object.keys(seo).length) values.seo = seo;
  if (g.imageAltTexts) values.images = images.map((img, i) => ({ ...img, alt: g.imageAltTexts![i] ?? img.alt }));
  return values;
}

export async function getAiLanguage() {
  return (await getSettings("ai")).language;
}
