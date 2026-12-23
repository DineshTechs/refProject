import { describe, expect, it } from "vitest";
import { describeFix } from "@/lib/seo/fix-now";

describe("Fix SEO message", () => {
  it("never says nothing is left while problems remain", () => {
    const m = describeFix({ before: 42, after: 42, fixed: [], open: ["Overview is thin (40 words).", "No product image."], problem: "AI writing is off." });
    expect(m).toContain("SEO score 42.");
    expect(m).toContain("Still needs you: Overview is thin");
    expect(m).not.toMatch(/nothing/i);
  });
  it("shows the score change and what was fixed", () => {
    const m = describeFix({ before: 40, after: 81, fixed: ["Overview written", "FAQs written"], open: [], problem: null });
    expect(m).toBe("SEO score 40 → 81. Fixed: Overview written; FAQs written.");
  });
});

import { sectionsToWrite } from "@/lib/seo/complete";

describe("what the AI writer fills", () => {
  it("writes empty benefits, use cases and related searches too", () => {
    expect(sectionsToWrite([], [], { benefits: true, useCases: true, relatedSearchTerms: true }).sort()).toEqual(["benefits", "relatedSearchTerms", "useCases"]);
    expect(sectionsToWrite([], [])).toEqual([]);
  });
});
