import { z } from "zod";
import { productInput, seoInput, type ProductInput } from "@/lib/products/schema";

/**
 * What another site may send to PATCH /api/v1/products/:id. Pure (no database),
 * so unit tests cover the same rules the API uses.
 *
 * Only the fields that were sent are checked and changed. The names match what
 * GET returns, so a product can be read, changed and sent back; read-only
 * fields in it are ignored, and unknown names are refused to catch typos.
 */

const f = productInput.shape;

const patchFields = {
  title: f.title,
  slug: f.slug,
  status: f.status,
  language: f.language,
  brand: f.brand,
  manufacturer: f.manufacturer,
  model: f.model,
  sourceTitle: f.sourceTitle,
  shortDescription: f.shortDescription,
  overview: f.overview,
  features: z.array(z.string().trim().min(1).max(500)).max(20),
  highlights: f.highlights,
  benefits: f.benefits,
  useCases: f.useCases,
  pros: f.pros,
  cons: f.cons,
  faqs: f.faqs,
  relatedSearchTerms: f.relatedSearchTerms,
  editorialNote: f.editorialNote,
  accentColor: f.accentColor.nullable(),
  categoryId: z.string().min(1).nullable(),
  categoryIds: f.categoryIds,
  tags: f.tags,
  isFeatured: f.isFeatured,
  isTrending: f.isTrending,
  isRecommended: f.isRecommended,
  images: z
    .array(z.object({ url: z.string().trim().url().max(2048).startsWith("https://", "Must be an https:// URL"), alt: z.string().trim().max(250).nullish(), isPrimary: z.boolean().default(false) }))
    .max(20),
  specifications: z
    .array(z.object({ name: z.string().trim().min(1).max(120), value: z.string().trim().min(1).max(500), group: z.string().trim().max(80).nullish(), verified: z.boolean().optional() }))
    .max(80),
  amazonLinks: z.array(z.object({ url: z.string().trim().url().max(2048), isPrimary: z.boolean().default(false) })).max(10),
  flipkartUrl: f.flipkartUrl.nullable(),
  myntraUrl: f.myntraUrl.nullable(),
  seo: z.record(z.string(), z.unknown()),
};

type PatchFields = typeof patchFields;
export type ProductPatch = { [K in Exclude<keyof PatchFields, "seo">]?: z.output<PatchFields[K]> } & { seo?: Partial<ProductInput["seo"]> };

export const EDITABLE_FIELDS = Object.keys(patchFields) as (keyof PatchFields)[];
export const LINK_FIELDS = ["amazonLinks", "flipkartUrl", "myntraUrl"] as const;

/** Returned by GET, never changed by PATCH. */
export const READ_ONLY_FIELDS = [
  "id", "asin", "store", "url", "category", "categories", "links", "price", "seoScore", "completeness", "missingFields", "createdAt", "updatedAt", "publishedAt",
] as const;

export type PatchResult = { ok: true; patch: ProductPatch; fields: string[] } | { ok: false; error: string };

const issueText = (prefix: string, e: z.ZodError) => `${[prefix, ...e.issues[0].path].join(".")}: ${e.issues[0].message}`;

/** Checks each field that was sent on its own, so nothing left out gets a default value. */
export function parseProductPatch(body: unknown): PatchResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send a JSON object with the fields to change." };
  const patch: Record<string, unknown> = {};
  const skip = new Set<string>(READ_ONLY_FIELDS);
  for (const [key, value] of Object.entries(body)) {
    if (skip.has(key)) continue;
    if (!Object.hasOwn(patchFields, key)) return { ok: false, error: `Unknown field "${key}".` };
    if (value === undefined) continue;
    if (key === "seo") {
      if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "seo: must be an object." };
      const seo: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        if (!Object.hasOwn(seoInput.shape, k)) return { ok: false, error: `Unknown field "seo.${k}".` };
        const r = seoInput.shape[k as keyof typeof seoInput.shape].safeParse(v);
        if (!r.success) return { ok: false, error: issueText(`seo.${k}`, r.error) };
        seo[k] = r.data;
      }
      if (Object.keys(seo).length) patch.seo = seo;
      continue;
    }
    const r = patchFields[key as keyof PatchFields].safeParse(value);
    if (!r.success) return { ok: false, error: issueText(key, r.error) };
    patch[key] = r.data;
  }
  const fields = Object.keys(patch);
  if (!fields.length) return { ok: false, error: "Nothing to change: send at least one editable field." };
  return { ok: true, patch: patch as ProductPatch, fields };
}

const int = (min: number, max: number, def: number) => z.coerce.number().int().min(min).max(max).default(def);

export const listQuery = z
  .object({
    page: int(1, 100_000, 1),
    limit: z.coerce.number().int().min(1).max(1000).optional(),
    status: z.enum(["published", "draft", "review", "archived", "all"]).default("published"),
    q: z.string().trim().max(100).optional(),
    category: z.string().trim().max(120).optional(),
    brand: z.string().trim().max(120).optional(),
    store: z.enum(["amazon", "flipkart", "myntra"]).optional(),
    updatedSince: z
      .string()
      .refine((s) => !Number.isNaN(Date.parse(s)), "Use a date like 2026-12-27T10:00:00Z")
      .transform((s) => new Date(s))
      .optional(),
    view: z.enum(["full", "ids"]).default("full"),
  })
  .strict()
  .transform((q) => ({ ...q, limit: Math.min(q.limit ?? (q.view === "ids" ? 1000 : 20), q.view === "ids" ? 1000 : 100) }));
export type ListQuery = z.output<typeof listQuery>;

/**
 * What another site may send to POST /api/v1/imports: a search on a store for
 * a kind of product (for example "dehumidifier for bedroom"). The best match
 * is imported through the normal import pipeline.
 */
export const importBody = z
  .object({
    keyword: z.string().trim().min(2, "keyword: enter what to search for.").max(100),
    store: z.enum(["amazon", "flipkart"]).default("amazon"),
    sort: z.enum(["featured", "best", "rated"]).default("rated"),
    limit: z.number().int().min(1).max(3).default(1),
    /** Why the product is wanted (shown in the audit log), e.g. the problem it should solve. */
    reason: z.string().trim().max(300).default(""),
  })
  .strict();
export type ImportBody = z.infer<typeof importBody>;
