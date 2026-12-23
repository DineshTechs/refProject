import { describe, expect, it } from "vitest";
import { checkIdeas, cleanSearchTerm, countActions, plainIdeas, rankSignals, type Activity } from "@/lib/audience/signals";

const t = (count: number, recent = count) => ({ count, recent });
const activity: Activity = {
  searches: [
    { query: "air fryer", results: 0, ...t(6) },
    { query: "Air  Fryer", results: 0, ...t(2) },
    { query: "headphones", results: 12, ...t(8) },
    { query: "ravi@example.com", results: 0, ...t(50) },
  ],
  products: [{ title: "boAt Airdopes 141", category: "Audio", views: t(20), clicks: t(4) }],
  categories: [
    { name: "Audio", productCount: 9, views: t(3) },
    { name: "Books", productCount: 2, views: t(0) },
  ],
  guides: [{ title: "Best heaters", views: t(2) }],
};

describe("audience interests", () => {
  it("keeps contact details, links and code out of what is learned from", () => {
    expect(cleanSearchTerm("  Room   Heater 2000W ")).toBe("room heater 2000w");
    for (const q of ["a@b.in", "98765 43210", "call +91-98765-43210", "https://x.y", "buy at spam.ru", "<script>", "1' or 1=1;", "ab", "12345", "x".repeat(61)]) expect(cleanSearchTerm(q)).toBeNull();
    expect(cleanSearchTerm("हीटर रूम")).toBe("हीटर रूम");
  });

  it("ranks unanswered searches above answered ones and merges spellings", () => {
    const s = rankSignals(activity);
    expect(s.map((x) => x.id)).toEqual(s.map((_, i) => `s${i + 1}`));
    const search = s.filter((x) => x.kind === "search");
    expect(search.map((x) => [x.label, x.score])).toEqual([["air fryer", 48], ["headphones", 32]]);
    expect(search[0].detail).toBe('Searched "air fryer" 8 times, nothing found');
    expect(s.find((x) => x.kind === "product")!.score).toBe(40);
    expect(s.find((x) => x.label === "Audio")!.score).toBe(26);
    expect(s.some((x) => x.label === "Books" || x.label.includes("@"))).toBe(false);
  });

  it("lets old activity fade", () => {
    const s = rankSignals({ searches: [{ query: "old thing", results: 9, count: 10, recent: 1 }, { query: "new thing", results: 9, count: 3, recent: 3 }], products: [], categories: [], guides: [] });
    expect(s[0].label).toBe("new thing");
  });

  it("counts actions without the searches it leaves out", () => {
    expect(countActions(activity)).toEqual({ searches: 16, clicks: 4, views: 25, total: 45 });
  });

  it("accepts only ideas backed by a real signal, strongest first", () => {
    const s = rankSignals(activity);
    const id = (label: string) => s.find((x) => x.label === label)!.id;
    const ideas = checkIdeas(
      [
        { search: "Over-ear Headphones", signals: [id("headphones")] },
        { search: "air fryer", signals: [id("air fryer"), "s99"] },
        { search: "gold coins", signals: ["s99"] },
        { search: "nothing behind it", signals: [] },
        { search: "Air Fryer", signals: [id("Best heaters")] },
        "junk",
      ],
      s,
    );
    expect(ideas.map((i) => i.keyword)).toEqual(["air fryer", "over-ear headphones"]);
    expect(ideas[0].why).toHaveLength(2);
    expect(checkIdeas("nope", s)).toEqual([]);
  });

  it("works from searches and categories without AI", () => {
    expect(plainIdeas(rankSignals(activity)).map((i) => i.keyword)).toEqual(["air fryer", "headphones", "audio"]);
  });
});
