import { describe, expect, it } from "vitest";
import { answeredFaqs, plainSource, splitCons } from "@/lib/content/listing-gaps";

// Texts as they stood on the live site on 31 Dec 2026.
describe("listing gaps", () => {
  it("keeps real drawbacks and moves missing information", () => {
    const real = [
      "RAM is limited to 4 GB, which may restrict heavy multitasking",
      "Comes with no warranty",
      "Does not feature a front or rear camera",
      "Smart plugs must be purchased separately to control non-smart appliances",
      "Not recommended for long-term use with an extension cord",
      "Requires dry clean maintenance exclusively",
      "Limited 1-month warranty coverage",
    ];
    const gaps = [
      "Specific water-resistance ratings are not provided",
      "Wattage and power consumption figures are missing from the verified data",
      "Compatibility details for third-party companion apps require verification",
      "Limited information provided regarding exact dimensions",
      "Specific sizing details must be verified on the retailer listing",
      "Information regarding waterproof or thermal insulation features is absent",
    ];
    expect(splitCons([...real, ...gaps])).toEqual({ cons: real, checks: gaps });
  });
  it("replaces internal wording and nothing else", () => {
    expect(plainSource("The provided facts do not specify the capacity.")).toBe("The listing details do not specify the capacity.");
    expect(plainSource("Weight is not mentioned in the verified facts")).toBe("Weight is not mentioned in the listing");
    expect(plainSource("Read the full details in the manual. The specifications are clear.")).toBe("Read the full details in the manual. The specifications are clear.");
  });
  it("leaves out questions the page cannot answer", () => {
    const faqs = [
      { question: "How much RAM?", answer: "It has 6 GB of RAM. Expandable storage is not mentioned." },
      { question: "Is it washable?", answer: "Washing instructions are not available in the current product details. Please check the label." },
    ];
    expect(answeredFaqs(faqs)).toEqual([faqs[0]]);
  });
});
