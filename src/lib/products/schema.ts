import { z } from "zod";

const trimmed = (max: number) => z.string().trim().max(max);
const list = (max: number, itemMax = 500) => z.array(trimmed(itemMax).min(1)).max(max).default([]);
const httpsUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => u.startsWith("https://"), "Must be an https:// URL");

export const faqSchema = z.object({
  question: trimmed(300).min(3),
  answer: trimmed(2000).min(3),
});
export type Faq = z.infer<typeof faqSchema>;

export const productImageInput = z.object({
  id: z.string().optional(),
  url: httpsUrl,
  alt: trimmed(250).optional().default(""),
  isPrimary: z.boolean().default(false),
  source: z.enum(["AMAZON_API", "MANUAL_URL", "UPLOAD"]).default("MANUAL_URL"),
});

export const specInput = z.object({
  name: trimmed(120).min(1),
  value: trimmed(500).min(1),
  group: trimmed(80).optional().nullable(),
  source: z.enum(["CREATORS_API", "MANUAL"]).default("MANUAL"),
  verified: z.boolean().default(false),
});

export const affiliateLinkInput = z.object({
  id: z.string().optional(),
  url: z.string().trim().url().max(2048),
  isPrimary: z.boolean().default(false),
});

export const seoInput = z.object({
  metaTitle: trimmed(90).optional().nullable(),
  metaDescription: trimmed(200).optional().nullable(),
  canonicalUrl: z.union([z.literal(""), httpsUrl, z.string().regex(/^\/[^\s]*$/)]).optional().nullable(),
  ogTitle: trimmed(120).optional().nullable(),
  ogDescription: trimmed(250).optional().nullable(),
  ogImage: z.union([z.literal(""), httpsUrl]).optional().nullable(),
  focusKeyword: trimmed(100).optional().nullable(),
  keywords: list(20, 80),
  noindex: z.boolean().default(false),
});

export const productInput = z.object({
  title: trimmed(250).min(3, "Title is required"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(90)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens"),
  status: z.enum(["DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"]),
  language: z.enum(["en", "hi"]).default("en"),
  brand: trimmed(120).optional().nullable(),
  manufacturer: trimmed(120).optional().nullable(),
  model: trimmed(120).optional().nullable(),
  sourceTitle: trimmed(500).optional().nullable(),
  shortDescription: trimmed(600).optional().nullable(),
  overview: trimmed(20000).optional().nullable(),
  highlights: list(15),
  benefits: list(15),
  useCases: list(15),
  pros: list(12),
  cons: list(12),
  faqs: z.array(faqSchema).max(15).default([]),
  relatedSearchTerms: list(20, 120),
  editorialNote: trimmed(1000).optional().nullable(),
  /** Product page accent color (#rrggbb); "" uses the site default. */
  accentColor: z.union([z.literal(""), z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb color")]).default(""),
  primaryCategoryId: z.string().optional().nullable(),
  categoryIds: z.array(z.string()).max(10).default([]),
  tags: list(20, 50),
  isFeatured: z.boolean().default(false),
  isTrending: z.boolean().default(false),
  isRecommended: z.boolean().default(false),
  images: z.array(productImageInput).max(20).default([]),
  specifications: z.array(specInput).max(80).default([]),
  affiliateLinks: z.array(affiliateLinkInput).max(10).default([]),
  /** Flipkart product page or affiliate link for the same product ("" = none). */
  flipkartUrl: z.union([z.literal(""), z.string().trim().url().max(2048)]).default(""),
  /** Myntra product page for the same product ("" = none). */
  myntraUrl: z.union([z.literal(""), z.string().trim().url().max(2048)]).default(""),
  seo: seoInput,
});
export type ProductInput = z.infer<typeof productInput>;

/** Fields required before a product can be considered complete. */
export const REQUIRED_PRODUCT_FIELDS = [
  ["title", "Product title"],
  ["image", "At least one product image"],
  ["affiliateLink", "Affiliate link"],
  ["category", "Primary category"],
  ["shortDescription", "Short description"],
  ["overview", "Detailed overview"],
] as const;

export function computeMissingFields(p: {
  title?: string | null;
  imageCount: number;
  affiliateLinkCount: number;
  primaryCategoryId?: string | null;
  shortDescription?: string | null;
  overview?: string | null;
  dataSource: "CREATORS_API" | "MANUAL" | "AI_EDITORIAL";
  hasApiData: boolean;
}): string[] {
  const missing: string[] = [];
  if (!p.title?.trim()) missing.push("title");
  if (p.imageCount === 0) missing.push("image");
  if (p.affiliateLinkCount === 0) missing.push("affiliateLink");
  if (!p.primaryCategoryId) missing.push("category");
  if (!p.shortDescription?.trim()) missing.push("shortDescription");
  if (!p.overview?.trim()) missing.push("overview");
  if (!p.hasApiData) missing.push("amazonApiData");
  return missing;
}

export const MISSING_FIELD_LABELS: Record<string, string> = {
  ...Object.fromEntries(REQUIRED_PRODUCT_FIELDS),
  amazonApiData: "Verified Amazon API data (price, availability, specs not retrieved)",
};
