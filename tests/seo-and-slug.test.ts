import { describe, expect, it } from "vitest";
import { scoreProductSeo, type ProductSeoInput } from "@/lib/seo/score";
import { productSlugBase, slugify, uniqueSlug } from "@/lib/slug";
import { computeMissingFields } from "@/lib/products/schema";

const base: ProductSeoInput = {
  title: "Acme X1 Wireless Earbuds with ANC",
  slug: "acme-x1-wireless-earbuds",
  metaTitle: "Acme X1 Wireless Earbuds: Features and Specs",
  metaDescription: "Acme X1 earbuds explained: active noise cancellation, battery details, fit and who they suit, based on the published specifications.",
  focusKeyword: "acme x1 earbuds",
  canonicalUrl: null,
  noindex: false,
  shortDescription: "Acme X1 earbuds with active noise cancellation for commuters and calls, explained from the published specifications.",
  overview: "## Design\n" + "Word ".repeat(250) + "\n## Battery\n" + "Text ".repeat(200),
  highlights: ["ANC", "Bluetooth 5.3", "USB-C charging"],
  benefits: ["Quieter commute", "Easy charging"],
  useCases: ["Commuting", "Calls"],
  pros: ["ANC"],
  cons: ["No wireless charging"],
  faqs: [
    { question: "Does it have ANC?", answer: "Yes, according to the listing." },
    { question: "Which port?", answer: "USB-C." },
  ],
  sourceFeatures: [],
  specsCount: 6,
  images: [{ url: "https://m.media-amazon.com/images/I/x.jpg", alt: "Acme X1 earbuds in case" }],
  brand: "Acme",
  hasPrimaryCategory: true,
  relatedCount: 4,
  hasAffiliateLink: true,
  otherOverviews: [],
};

describe("SEO score", () => {
  it("scores a complete page highly and an empty page low", () => {
    const good = scoreProductSeo(base);
    const bad = scoreProductSeo({
      ...base,
      metaTitle: null,
      metaDescription: null,
      shortDescription: null,
      overview: null,
      highlights: [],
      faqs: [],
      specsCount: 0,
      images: [],
      brand: null,
      hasPrimaryCategory: false,
      relatedCount: 0,
    });
    expect(good.score).toBeGreaterThanOrEqual(80);
    expect(bad.score).toBeLessThan(40);
    expect(bad.issues.length).toBeGreaterThan(good.issues.length);
    expect(good.score).toBeLessThanOrEqual(100);
  });

  it("penalises near-duplicate overviews", () => {
    const dup = scoreProductSeo({ ...base, otherOverviews: [base.overview!] });
    expect(dup.score).toBeLessThan(scoreProductSeo(base).score);
  });
});

describe("slugs", () => {
  it("creates URL-safe slugs", () => {
    expect(slugify("  Hello, Wörld! 2024 ")).toBe("hello-world-2024");
    expect(slugify("a".repeat(200)).length).toBeLessThanOrEqual(80);
  });
  it("builds product slugs", () => {
    expect(productSlugBase("Acme X1 Wireless Earbuds", "Acme")).toMatch(/^acme-x1-wireless-earbuds/);
  });
  it("adds a suffix when a slug is taken", async () => {
    const taken = new Set(["earbuds", "earbuds-2"]);
    expect(await uniqueSlug("earbuds", async (s) => taken.has(s))).toBe("earbuds-3");
  });
});

describe("import completeness", () => {
  it("never treats a product without Amazon API data as complete", () => {
    const missing = computeMissingFields({
      title: "x",
      imageCount: 1,
      affiliateLinkCount: 1,
      primaryCategoryId: "c",
      shortDescription: "s",
      overview: "o",
      dataSource: "MANUAL",
      hasApiData: false,
    });
    expect(missing).toEqual(["amazonApiData"]);
  });
});

import { buildLlmsTxt, clip } from "@/lib/seo/llms";

describe("llms.txt and clipping", () => {
  it("clips on a word boundary and flattens markdown", () => {
    expect(clip("**Boat** Airdopes 141 wireless earbuds with 42h playtime", 30, "")).toBe("Boat Airdopes 141 wireless");
    expect(clip("Short", 30)).toBe("Short");
    expect(clip("See [our guide](https://x.y) now", 100)).toBe("See our guide now");
  });

  it("builds an llms.txt with sections and skips empty ones", () => {
    const txt = buildLlmsTxt({
      siteName: "Wise Guide",
      summary: "Buying guides for India",
      facts: ["Prices in INR"],
      sections: [
        { title: "Buying guides", links: [{ title: "Best [earbuds]", url: "https://e.x/guides/earbuds", note: "Top picks" }] },
        { title: "Empty", links: [] },
      ],
    });
    expect(txt).toContain("# Wise Guide\n\n> Buying guides for India");
    expect(txt).toContain("- [Best earbuds](https://e.x/guides/earbuds): Top picks");
    expect(txt).not.toContain("## Empty");
  });
});
