import { describe, expect, it } from "vitest";
import { LEGAL_PAGES } from "../prisma/seed-content";
import { fixText, TEXT_FIXES } from "@/lib/content/starter-text-fixes";
import { homeCategories, withAncestors, withoutEmptySections } from "@/lib/public/visible";

const item = (id: string, href: string, parentId: string | null = null) => ({ id, href, parentId });

describe("menus", () => {
  it("drops links to empty sections, however they are written", () => {
    const items = [item("1", "/categories"), item("2", "/guides"), item("3", "/blog/"), item("4", "https://wiseguide.shop/gifts"), item("5", "/guides/best-earbuds")];
    expect(withoutEmptySections(items, ["/guides", "/gifts", "/blog"]).map((i) => i.id)).toEqual(["1", "5"]);
    expect(withoutEmptySections(items, [])).toEqual(items);
  });
  it("keeps an empty section that still has links under it", () => {
    const items = [item("1", "/guides"), item("2", "/category/earbuds", "1")];
    expect(withoutEmptySections(items, ["/guides"])).toEqual(items);
  });
});

describe("categories", () => {
  it("counts a parent as filled when a subcategory has products", () => {
    const cats = [
      { id: "a", parentId: null },
      { id: "b", parentId: "a" },
      { id: "c", parentId: "b" },
      { id: "x", parentId: null },
    ];
    expect([...withAncestors(cats, ["c"])].sort()).toEqual(["a", "b", "c"]);
  });
  it("shows featured categories first, then other main ones", () => {
    const c = (id: string, isFeatured: boolean, parentId: string | null = null) => ({ id, isFeatured, parentId });
    const shown = [c("beauty", false), c("electronics", true), c("phones", true, "electronics"), c("serums", false, "beauty"), c("fashion", false)];
    expect(homeCategories(shown, 3).map((x) => x.id)).toEqual(["electronics", "phones", "beauty"]);
  });
});

describe("starter text fixes", () => {
  it("leaves the corrected texts and edited texts alone", () => {
    for (const slug of Object.keys(TEXT_FIXES)) {
      const content = LEGAL_PAGES.find((p) => p.slug === slug)!.content;
      expect(fixText(slug, content)).toBe(content);
      expect(content).not.toMatch(/Creators API|reviewed by our editors/);
      for (const [from, to] of TEXT_FIXES[slug]) {
        expect(content).toContain(to);
        expect(fixText(slug, `Mine. ${from} End.`)).toBe(`Mine. ${to} End.`);
      }
    }
    expect(fixText("terms", "anything")).toBe("anything");
  });
});
