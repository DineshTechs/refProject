import { describe, expect, it } from "vitest";
import { AUDIO_GUIDES } from "@/lib/content/audio-guides";
import { guideInput } from "@/lib/content/editorial";
import { slugify } from "@/lib/slug";

describe("audio guide drafts", () => {
  it.each(AUDIO_GUIDES.map((g) => [g.slug, g] as const))("%s fits the guide rules", (slug, g) => {
    expect(slugify(slug)).toBe(slug);
    expect(() => guideInput.parse({ ...g, items: g.items.map((i) => ({ ...i, productId: i.product })), seo: { metaTitle: g.metaTitle, metaDescription: g.metaDescription, noindex: false } })).not.toThrow();
    expect(g.metaTitle.length).toBeGreaterThanOrEqual(30);
    expect(g.metaTitle.length).toBeLessThanOrEqual(65);
    expect(g.metaDescription.length).toBeGreaterThanOrEqual(110);
    expect(g.metaDescription.length).toBeLessThanOrEqual(160);
    expect(g.items.length).toBeGreaterThanOrEqual(2);
    expect(g.faqs.length).toBeGreaterThanOrEqual(3);
    // Store prices are never typed by hand.
    expect(JSON.stringify(g)).not.toMatch(/₹|Rs\.?\s?\d/);
    expect(`${g.intro} ${g.howToChoose} ${g.body}`).not.toContain("undefined");
  });
});
