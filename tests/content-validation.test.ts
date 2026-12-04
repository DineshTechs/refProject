import { describe, expect, it } from "vitest";
import { cleanList, cleanProse, copyWarning, filterLinks, unverifiedSpecs } from "@/lib/ai/validate";
import { containment, findProhibitedClaims, jaccard, shingles } from "@/lib/seo/text";

const facts = "Brand: Acme\nBattery: 5000 mAh\nDisplay: 6.5 inch\nCharging: 33W fast charging";

describe("AI output validation", () => {
  it("flags numeric specs that are not in the verified facts", () => {
    expect(unverifiedSpecs("It has a 5000 mAh battery and a 6.5 inch screen.", facts)).toEqual([]);
    expect(unverifiedSpecs("It has a 6000 mAh battery and 120Hz refresh rate.", facts)).toEqual(expect.arrayContaining(["6000 mAh", "120Hz"]));
  });

  it("removes fake testing claims, ratings, prices and unverified specs", () => {
    const text = [
      "The phone has a 5000 mAh battery.",
      "We tested it for two weeks.",
      "Customers love it.",
      "It is rated 4.5 out of 5 stars.",
      "It costs ₹12,999 right now.",
      "Hurry, limited time deal!",
      "It supports 120Hz refresh.",
      "The 33W charger is included in the specs.",
    ].join(" ");
    const r = cleanProse(text, facts);
    expect(r.text).toContain("5000 mAh battery");
    expect(r.text).toContain("33W");
    for (const bad of ["We tested", "Customers love", "out of 5", "₹12,999", "Hurry", "120Hz"]) expect(r.text).not.toContain(bad);
    expect(r.removed.length).toBe(6);
  });

  it("keeps markdown headings intact", () => {
    const r = cleanProse("## Battery\nThe 5000 mAh cell is large.\n\n## Display\nWe tested the screen outdoors.", facts);
    expect(r.text).toContain("## Battery");
    expect(r.text).toContain("## Display");
    expect(r.text).not.toContain("tested");
  });

  it("cleans list items and removes duplicates", () => {
    const r = cleanList(["- 5000 mAh battery", "5000 mAh battery", "Best selling on Amazon", "Guaranteed lowest price"], facts);
    expect(r.items).toEqual(["5000 mAh battery"]);
  });

  it("keeps only allow-listed internal links", () => {
    const r = filterLinks("See [phones](/category/phones) or [this](https://evil.example) and [x](/product/unknown).", new Set(["/category/phones"]));
    expect(r.text).toBe("See [phones](/category/phones) or this and x.");
    expect(r.dropped).toEqual(["https://evil.example", "/product/unknown"]);
  });

  it("detects prohibited claims directly", () => {
    expect(findProhibitedClaims("In our testing the battery lasted long.")).not.toHaveLength(0);
    expect(findProhibitedClaims("The battery capacity is 5000 mAh.")).toHaveLength(0);
  });
});

describe("duplicate and copy detection", () => {
  const a = "This compact speaker has a strong battery and a water resistant body that suits outdoor trips and small rooms alike.";
  it("scores near-identical text as similar and different text as dissimilar", () => {
    expect(jaccard(shingles(a), shingles(a.replace("compact", "small")))).toBeGreaterThan(0.5);
    expect(jaccard(shingles(a), shingles("A laptop with a bright screen and a comfortable keyboard for students who type a lot every day."))).toBeLessThan(0.1);
  });

  it("flags copying of Amazon feature bullets", () => {
    const bullets = ["Powerful 40mm drivers deliver deep bass and crisp highs for all your music", "Up to 30 hours of playback on a single charge"];
    expect(containment(bullets[0] + ". Up to 30 hours of playback on a single charge.", bullets.join("\n"))).toBeGreaterThan(0.5);
    expect(copyWarning(bullets.join(". "), bullets)).toMatch(/closely matches/);
    expect(copyWarning("A fresh explanation of what the drivers and battery mean for daily listening.", bullets)).toBeNull();
  });
});
