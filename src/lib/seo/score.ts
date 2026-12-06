import { containment, findProhibitedClaims, jaccard, shingles, stripMarkdown, wordCount } from "@/lib/seo/text";

export type SeoIssue = { severity: "error" | "warning" | "info"; code: string; message: string };
export type SeoReport = { score: number; issues: SeoIssue[]; breakdown: Record<string, { score: number; max: number }> };

export type ProductSeoInput = {
  title: string;
  slug: string;
  metaTitle: string | null;
  metaDescription: string | null;
  focusKeyword: string | null;
  canonicalUrl: string | null;
  noindex: boolean;
  shortDescription: string | null;
  overview: string | null;
  highlights: string[];
  benefits: string[];
  useCases: string[];
  pros: string[];
  cons: string[];
  faqs: { question: string; answer: string }[];
  sourceFeatures: string[];
  specsCount: number;
  images: { url: string; alt: string | null }[];
  brand: string | null;
  hasPrimaryCategory: boolean;
  relatedCount: number;
  hasAffiliateLink: boolean;
  /** Overviews of other products used for near-duplicate detection. */
  otherOverviews: string[];
};

/**
 * Scores a product page 0–100. The weights follow the requested criteria:
 * title, meta description, completeness, headings, originality, image
 * accessibility, internal links, technical SEO and structured data validity.
 * A score is an editorial aid, not a prediction of rankings.
 */
export function scoreProductSeo(p: ProductSeoInput): SeoReport {
  const issues: SeoIssue[] = [];
  const breakdown: SeoReport["breakdown"] = {};
  const add = (key: string, max: number, score: number) => {
    breakdown[key] = { max, score: Math.max(0, Math.min(max, Math.round(score))) };
  };

  // Title (15)
  {
    const t = p.metaTitle || p.title;
    let s = 15;
    if (!p.metaTitle) {
      s -= 3;
      issues.push({ severity: "info", code: "meta_title_default", message: "SEO title not set; the product title is used." });
    }
    if (t.length < 25) {
      s -= 6;
      issues.push({ severity: "warning", code: "title_short", message: `SEO title is short (${t.length} chars). Aim for 30–60.` });
    } else if (t.length > 65) {
      s -= 5;
      issues.push({ severity: "warning", code: "title_long", message: `SEO title is long (${t.length} chars) and may be truncated.` });
    }
    if (p.focusKeyword && !t.toLowerCase().includes(p.focusKeyword.toLowerCase())) {
      s -= 3;
      issues.push({ severity: "info", code: "title_keyword", message: "Focus keyword is not in the SEO title." });
    }
    add("title", 15, s);
  }

  // Meta description (15)
  {
    const d = p.metaDescription ?? "";
    let s = 15;
    if (!d) {
      s = 0;
      issues.push({ severity: "error", code: "meta_description_missing", message: "Meta description is missing." });
    } else if (d.length < 70) {
      s -= 7;
      issues.push({ severity: "warning", code: "meta_description_short", message: `Meta description is short (${d.length} chars). Aim for 120–160.` });
    } else if (d.length > 165) {
      s -= 5;
      issues.push({ severity: "warning", code: "meta_description_long", message: `Meta description is long (${d.length} chars).` });
    }
    add("metaDescription", 15, s);
  }

  // Content completeness (20)
  {
    let s = 0;
    const overviewWords = wordCount(stripMarkdown(p.overview ?? ""));
    if (p.shortDescription && wordCount(p.shortDescription) >= 20) s += 3;
    else issues.push({ severity: "warning", code: "short_description", message: "Short description is missing or too brief." });
    if (overviewWords >= 250) s += 6;
    else if (overviewWords >= 120) {
      s += 3;
      issues.push({ severity: "info", code: "overview_brief", message: `Overview is ${overviewWords} words; 250+ is more useful.` });
    } else issues.push({ severity: "warning", code: "overview_thin", message: `Overview is thin (${overviewWords} words).` });
    if (p.highlights.length >= 3) s += 3;
    else issues.push({ severity: "info", code: "highlights", message: "Add at least 3 key highlights." });
    if (p.specsCount >= 3) s += 3;
    else issues.push({ severity: "info", code: "specs", message: "Fewer than 3 verified specifications." });
    if (p.faqs.length >= 2) s += 2;
    else issues.push({ severity: "info", code: "faqs", message: "Add at least 2 FAQs." });
    if (p.useCases.length >= 2 || p.benefits.length >= 2) s += 2;
    if (p.pros.length >= 1 && p.cons.length >= 1) s += 1;
    add("completeness", 20, s);
  }

  // Heading structure (5)
  {
    let s = 5;
    if (/^#\s/m.test(p.overview ?? "")) {
      s -= 3;
      issues.push({ severity: "warning", code: "extra_h1", message: "Overview contains an H1 (# heading). Use ## or ### instead." });
    }
    if ((p.overview ?? "").length > 1500 && !/^#{2,3}\s/m.test(p.overview ?? "")) {
      s -= 2;
      issues.push({ severity: "info", code: "no_subheadings", message: "Long overview without subheadings." });
    }
    add("headings", 5, s);
  }

  // Originality (15)
  {
    let s = 15;
    const text = [p.shortDescription, p.overview].filter(Boolean).join("\n");
    const source = p.sourceFeatures.join("\n");
    if (text && source) {
      const copied = containment(text, source);
      if (copied > 0.3) {
        s -= 10;
        issues.push({ severity: "error", code: "copied_source", message: `About ${Math.round(copied * 100)}% of the text matches Amazon's feature bullets. Rewrite in your own words.` });
      } else if (copied > 0.15) {
        s -= 4;
        issues.push({ severity: "warning", code: "partly_copied", message: "Some sentences closely match Amazon's feature bullets." });
      }
    }
    if (p.overview) {
      const mine = shingles(p.overview, 4);
      let worst = 0;
      for (const other of p.otherOverviews) worst = Math.max(worst, jaccard(mine, shingles(other, 4)));
      if (worst > 0.35) {
        s -= 8;
        issues.push({ severity: "warning", code: "near_duplicate", message: `Overview is very similar to another product page (${Math.round(worst * 100)}% overlap).` });
      }
    }
    const claims = findProhibitedClaims([text, ...p.faqs.map((f) => f.answer), ...p.pros, ...p.cons].join("\n"));
    if (claims.length) {
      s -= 5;
      for (const c of claims) issues.push({ severity: "error", code: "prohibited_claim", message: `Content check: ${c}` });
    }
    add("originality", 15, s);
  }

  // Image accessibility (10)
  {
    let s = 10;
    if (p.images.length === 0) {
      s = 0;
      issues.push({ severity: "error", code: "no_images", message: "No product image." });
    } else {
      const missing = p.images.filter((i) => !i.alt || i.alt.trim().length < 5).length;
      if (missing) {
        s -= Math.min(8, missing * 3);
        issues.push({ severity: "warning", code: "image_alt", message: `${missing} image(s) missing descriptive alt text.` });
      }
    }
    add("images", 10, s);
  }

  // Internal linking (10)
  {
    let s = 0;
    if (p.hasPrimaryCategory) s += 5;
    else issues.push({ severity: "warning", code: "no_category", message: "No primary category (needed for breadcrumbs and internal links)." });
    if (p.relatedCount >= 3) s += 5;
    else if (p.relatedCount >= 1) s += 3;
    else issues.push({ severity: "info", code: "no_related", message: "No related products linked yet." });
    add("internalLinks", 10, s);
  }

  // Technical (5)
  {
    let s = 5;
    if (p.slug.length > 75 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) {
      s -= 2;
      issues.push({ severity: "warning", code: "slug", message: "URL slug is long or contains invalid characters." });
    }
    if (p.noindex) {
      s -= 3;
      issues.push({ severity: "warning", code: "noindex", message: "Page is set to noindex." });
    }
    if (!p.hasAffiliateLink) {
      issues.push({ severity: "error", code: "no_affiliate_link", message: "No affiliate link: the purchase button will be hidden." });
    }
    add("technical", 5, s);
  }

  // Structured data (5)
  {
    let s = 5;
    if (!p.images.length) s -= 3;
    if (!p.brand) {
      s -= 1;
      issues.push({ severity: "info", code: "schema_brand", message: "Brand missing from Product structured data." });
    }
    if (!p.shortDescription && !p.metaDescription) s -= 1;
    add("structuredData", 5, s);
  }

  // Answer and AI-search readiness (advice only; does not change the score).
  {
    const t = (p.metaTitle || p.title).toLowerCase();
    if (p.brand && !t.includes(p.brand.toLowerCase())) {
      issues.push({ severity: "info", code: "title_brand", message: "Brand is not in the SEO title; shoppers and answer engines search by brand + model." });
    }
    const longAnswers = p.faqs.filter((f) => wordCount(f.answer) > 80).length;
    if (longAnswers) {
      issues.push({ severity: "info", code: "faq_answer_long", message: `${longAnswers} FAQ answer(s) run over 80 words. Start each answer with a direct 1–2 sentence reply.` });
    }
    if (!p.pros.length || !p.cons.length) {
      issues.push({ severity: "info", code: "pros_cons", message: "Add both pros and cons: they are shown on the page and added to the Product structured data as review notes." });
    }
    if (p.specsCount < 5) {
      issues.push({ severity: "info", code: "specs_for_answers", message: "Five or more verified specifications make the page easier to quote for spec questions (size, battery, warranty)." });
    }
  }

  const score = Object.values(breakdown).reduce((a, b) => a + b.score, 0);
  return { score, issues, breakdown };
}
