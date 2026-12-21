import { describe, expect, it } from "vitest";
import { buildMetaDescription, buildMetaTitle, planSeoFixes, type AutofixInput } from "@/lib/seo/autofix";
import { accentPalette, contrast, dominantColor, DEFAULT_ACCENT, normalizeHex } from "@/lib/color";

const base: AutofixInput = {
  title: "Airdopes 141 Wireless Earbuds with 42H Playtime (Bold Black)",
  slug: "boat-airdopes-141",
  brand: "boAt",
  model: "Airdopes 141",
  categoryName: "Earbuds",
  shortDescription: "Budget true wireless earbuds for daily commutes.",
  overview: "# Big heading\n\nSome text here.",
  specs: [
    { name: "Battery life", value: "42 hours" },
    { name: "Bluetooth", value: "5.1" },
    { name: "Price", value: "₹1,299" },
  ],
  images: [
    { url: "https://m.media-amazon.com/a.jpg", alt: "" },
    { url: "https://m.media-amazon.com/b.jpg", alt: "boAt earbuds in their case" },
    { url: "https://m.media-amazon.com/c.jpg", alt: "x" },
  ],
  faqsCount: 0,
  highlightsCount: 5,
  prosCount: 2,
  consCount: 0,
  seo: { metaTitle: null, metaDescription: null, ogTitle: null, ogDescription: null },
};

describe("SEO autofix", () => {
  it("builds a brand-first title within 60 chars without bracket noise", () => {
    const t = buildMetaTitle(base);
    expect(t.startsWith("boAt Airdopes 141")).toBe(true);
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t).not.toContain("(");
  });

  it("writes a meta description with specs but never a price", () => {
    const d = buildMetaDescription(base);
    expect(d.length).toBeGreaterThanOrEqual(70);
    expect(d.length).toBeLessThanOrEqual(158);
    expect(d).toContain("Battery life 42 hours");
    expect(d).not.toMatch(/₹|price/i);
  });

  it("fixes metadata, alt text and H1s, and lists content gaps as advice", () => {
    const r = planSeoFixes(base);
    expect(r.patch.seo.metaTitle).toBeTruthy();
    expect(r.patch.seo.metaDescription).toBeTruthy();
    expect(r.patch.seo.ogTitle).toBe(r.patch.seo.metaTitle);
    expect(r.patch.images?.[0].alt).toContain("boAt");
    expect(r.patch.images?.[1].alt).toBe("boAt earbuds in their case");
    expect(r.patch.images?.[2].alt).toMatch(/view 3$/);
    expect(r.patch.overview).toBe("## Big heading\n\nSome text here.");
    expect(r.patch.slug).toBeUndefined();
    const codes = r.advice.map((a) => a.code);
    expect(codes).toEqual(expect.arrayContaining(["faqs", "pros_cons", "overview", "specs"]));
  });

  it("keeps good admin-written metadata", () => {
    const r = planSeoFixes({
      ...base,
      overview: "Fine",
      images: [{ url: "https://x/a.jpg", alt: "Front of the earbuds case" }],
      seo: {
        metaTitle: "Airdopes 141 review: specs, battery and fit",
        metaDescription: "Budget true wireless earbuds for daily commutes, with 42 hours of battery and Bluetooth 5.1. See specs, pros and cons before you buy.",
        ogTitle: "x",
        ogDescription: "y",
      },
    });
    expect(r.changes).toEqual([]);
  });

  it("cleans a bad slug", () => {
    const r = planSeoFixes({ ...base, slug: "Boat_Airdopes__141" });
    expect(r.patch.slug).toBe("boat-airdopes-141");
  });
});

describe("accent colors", () => {
  it("normalizes hex and falls back to the default", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("red")).toBeNull();
    expect(accentPalette(null).base).toBe(DEFAULT_ACCENT);
  });

  it("darkens pale colors so text stays readable", () => {
    const p = accentPalette("#ffe14d");
    expect(contrast(p.ink, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(p.soft).not.toBe("#ffffff");
  });

  it("finds the product color and ignores the white background", () => {
    const px: number[] = [];
    for (let i = 0; i < 64 * 64; i++) {
      if (i % 3 === 0) px.push(220, 30, 40, 255);
      else px.push(255, 255, 255, 255);
    }
    const c = dominantColor(px)!;
    expect(c).toMatch(/^#/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(180);
    expect(g).toBeLessThan(80);
    expect(b).toBeLessThan(80);
  });

  it("returns null for a black product on white", () => {
    const px: number[] = [];
    for (let i = 0; i < 4096; i++) px.push(...(i % 2 ? [10, 10, 12, 255] : [255, 255, 255, 255]));
    expect(dominantColor(px)).toBeNull();
  });
});
