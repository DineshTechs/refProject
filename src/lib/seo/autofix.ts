import { clip } from "@/lib/seo/llms";
import { slugify } from "@/lib/slug";

/**
 * Automatic SEO fixes for a product. Only changes that can be made safely
 * from the product's own data are applied (metadata, alt text, headings,
 * slug). Content problems (thin overview, missing FAQs) are returned as
 * advice: they need the AI writer or an editor. Nothing here invents facts.
 * Follows docs/seo/product-page-seo.md.
 */

export type AutofixInput = {
  title: string;
  slug: string;
  brand: string | null;
  model: string | null;
  categoryName: string | null;
  shortDescription: string | null;
  overview: string | null;
  specs: { name: string; value: string }[];
  images: { url: string; alt: string }[];
  faqsCount: number;
  highlightsCount: number;
  prosCount: number;
  consCount: number;
  seo: {
    metaTitle: string | null;
    metaDescription: string | null;
    ogTitle: string | null;
    ogDescription: string | null;
  };
};

export type AutofixPatch = {
  slug?: string;
  overview?: string;
  images?: { url: string; alt: string }[];
  seo: Partial<AutofixInput["seo"]>;
};

/** Content gaps the autofix cannot close; `section` names the AI writer section that can. */
export type AutofixAdvice = { code: string; message: string; section?: "shortDescription" | "overview" | "highlights" | "faqs" | "prosCons" };

export type AutofixResult = { patch: AutofixPatch; changes: string[]; advice: AutofixAdvice[] };

const words = (s: string | null | undefined) => (s ?? "").trim().split(/\s+/).filter(Boolean).length;
const has = (hay: string, needle: string | null) => !!needle && hay.toLowerCase().includes(needle.toLowerCase());

/** SEO title: brand + model + product type, 30–60 chars, cut on a word boundary. */
export function buildMetaTitle(p: Pick<AutofixInput, "title" | "brand" | "categoryName">): string {
  let t = p.title.replace(/\s*[([].*?[)\]]\s*/g, " ").replace(/\s+/g, " ").trim() || p.title.trim();
  if (p.brand && !has(t, p.brand)) t = `${p.brand} ${t}`;
  t = clip(t, 60, "");
  if (t.length < 30 && p.categoryName && !has(t, p.categoryName)) {
    const withCat = `${t} | ${p.categoryName}`;
    if (withCat.length <= 60) t = withCat;
  }
  return t;
}

/** Meta description: who it suits plus a concrete spec, 120–158 chars, no prices. */
export function buildMetaDescription(p: Pick<AutofixInput, "title" | "brand" | "shortDescription" | "specs">): string {
  const base = (p.shortDescription ?? "").replace(/\s+/g, " ").trim();
  if (base.length >= 120) return clip(base, 158);
  const parts = [base || `${p.title}${p.brand && !has(p.title, p.brand) ? ` by ${p.brand}` : ""}.`];
  const priceLike = /₹|\$|\brs\b|\binr\b|\bprice\b|\bmrp\b/i;
  const specs = p.specs.filter((s) => !priceLike.test(s.name) && !priceLike.test(s.value) && s.value.length <= 40).slice(0, 3);
  if (specs.length) parts.push(`Key specs: ${specs.map((s) => `${s.name} ${s.value}`).join(", ")}.`);
  parts.push("See specs, pros and cons, and FAQs before you buy.");
  let out = "";
  for (const part of parts) {
    const next = `${out} ${/[.!?]$/.test(part) ? part : `${part}.`}`.trim();
    if (next.length > 158) break;
    out = next;
  }
  return out.length >= 70 ? out : clip(parts.join(" "), 158);
}

export function planSeoFixes(p: AutofixInput): AutofixResult {
  const changes: string[] = [];
  const advice: AutofixAdvice[] = [];
  const patch: AutofixPatch = { seo: {} };

  // SEO title
  const mt = (p.seo.metaTitle ?? "").trim();
  const titleNow = mt || p.title;
  // An admin-written title of a good length is kept, even without the brand (that stays advice).
  if (!mt || mt.length < 25 || mt.length > 65) {
    const next = buildMetaTitle(p);
    if (next && next !== mt) {
      patch.seo.metaTitle = next;
      changes.push(mt ? `SEO title rewritten (${mt.length} → ${next.length} chars)` : `SEO title set (${next.length} chars)`);
    }
  }

  // Meta description
  const md = (p.seo.metaDescription ?? "").trim();
  if (!md || md.length < 70 || md.length > 165) {
    const next = md.length > 165 ? clip(md, 158) : buildMetaDescription(p);
    if (next && next !== md) {
      patch.seo.metaDescription = next;
      changes.push(md ? `Meta description resized (${md.length} → ${next.length} chars)` : `Meta description written (${next.length} chars)`);
    }
  }

  // Social titles follow the search ones when empty.
  if (!(p.seo.ogTitle ?? "").trim()) {
    patch.seo.ogTitle = patch.seo.metaTitle ?? titleNow.slice(0, 70);
    changes.push("Open Graph title filled");
  }
  if (!(p.seo.ogDescription ?? "").trim()) {
    const d = patch.seo.metaDescription || md || clip(p.shortDescription, 200);
    if (d) {
      patch.seo.ogDescription = d;
      changes.push("Open Graph description filled");
    }
  }

  // Image alt text: describe the product, numbered for extra views.
  const name = clip(p.brand && !has(p.title, p.brand) ? `${p.brand} ${p.title}` : p.title, 110, "");
  let altFixed = 0;
  const images = p.images.map((img, i) => {
    if (img.alt && img.alt.trim().length >= 5) return img;
    altFixed++;
    return { ...img, alt: i === 0 ? name : `${name}, view ${i + 1}` };
  });
  if (altFixed) {
    patch.images = images;
    changes.push(`Alt text added to ${altFixed} image(s)`);
  }

  // Only one H1 on the page (the product title): demote # headings in the overview.
  if (p.overview && /^#\s/m.test(p.overview)) {
    patch.overview = p.overview.replace(/^#\s/gm, "## ");
    changes.push("Overview H1 headings changed to H2");
  }

  // Slug: lowercase, hyphens, ≤ 75 chars. The editor records a redirect when it changes.
  if (p.slug.length > 75 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) {
    const s = slugify(p.slug, 75) || slugify(p.title, 75);
    if (s && s !== p.slug) {
      patch.slug = s;
      changes.push(`URL slug cleaned (/product/${s}); the old URL redirects`);
    }
  }

  // What needs writing, not fixing.
  if (words(p.shortDescription) < 20) advice.push({ code: "short_description", message: "Short description is missing or brief.", section: "shortDescription" });
  if (words(p.overview?.replace(/[#*_>`-]/g, " ")) < 250) advice.push({ code: "overview", message: "Overview is under 250 words.", section: "overview" });
  if (p.highlightsCount < 3) advice.push({ code: "highlights", message: "Fewer than 3 highlights.", section: "highlights" });
  if (p.faqsCount < 2) advice.push({ code: "faqs", message: "Fewer than 2 FAQs.", section: "faqs" });
  if (!p.prosCount || !p.consCount) advice.push({ code: "pros_cons", message: "Pros or cons missing.", section: "prosCons" });
  if (p.specs.length < 5) advice.push({ code: "specs", message: "Fewer than 5 verified specifications (add them on the Product data tab)." });
  if (!p.images.length) advice.push({ code: "images", message: "No product image." });
  if (!p.categoryName) advice.push({ code: "category", message: "No primary category (needed for breadcrumbs)." });

  return { patch, changes, advice };
}
