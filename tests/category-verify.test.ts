import { describe, expect, it } from "vitest";
import { categoryKey, categoryPaths, decideCategory, findSimilar } from "@/lib/categories/verify";

const cats = [
  { id: "e", name: "Electronics", parentId: null },
  { id: "m", name: "Mobiles", parentId: "e" },
  { id: "h", name: "Headphones & Earbuds", parentId: "e" },
  { id: "t", name: "Tablets", parentId: "e" },
];
const paths = categoryPaths(cats);

describe("category check", () => {
  it("builds full paths", () => {
    expect(paths.get("h")).toBe("Electronics > Headphones & Earbuds");
  });
  it("moves a wrong category only when the AI is sure", () => {
    const ans = { category: "Electronics > Headphones & Earbuds", currentFits: false, sure: true };
    expect(decideCategory(ans, "m", paths)).toBe("h");
    expect(decideCategory({ ...ans, sure: false }, "m", paths)).toBeNull();
    expect(decideCategory({ ...ans, currentFits: true }, "m", paths)).toBeNull();
  });
  it("fills a missing category with the best fit", () => {
    expect(decideCategory({ category: "electronics > tablets", currentFits: false, sure: false }, null, paths)).toBe("t");
  });
  it("ignores a category that is not in the list", () => {
    expect(decideCategory({ category: "Kitchen", currentFits: false, sure: true }, "m", paths)).toBeNull();
  });
  it("treats near-duplicate names as the same category", () => {
    expect(categoryKey("Tablet")).toBe(categoryKey("Tablets"));
    expect(categoryKey("Headphones and Earbuds")).toBe(categoryKey("Headphones & Earbuds"));
    expect(findSimilar("Tablet", cats)).toBe("t");
    expect(findSimilar("Air Fryers", cats)).toBeNull();
  });
});
