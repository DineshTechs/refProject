import { describe, expect, it } from "vitest";
import { appLinkUrl } from "@/lib/affiliate/app-link";

describe("appLinkUrl", () => {
  const fk = (url: string) => appLinkUrl({ marketplace: "FLIPKART", url });
  const az = (url: string, extra = {}) => appLinkUrl({ marketplace: "IN", url, asin: "B0ABCDEF12", trackingTag: "wise-21", ...extra });

  it("turns Flipkart product links into app links and keeps every parameter", () => {
    expect(fk("https://www.flipkart.com/phone/p/itm1?pid=MOBGTAGPTB3VS24W&affid=wise&affExtParam1=x")).toBe(
      "https://dl.flipkart.com/dl/phone/p/itm1?pid=MOBGTAGPTB3VS24W&affid=wise&affExtParam1=x",
    );
  });
  it("leaves Flipkart app links as they are", () => {
    const url = "https://dl.flipkart.com/dl/phone/p/itm1?pid=MOBGTAGPTB3VS24W&affid=wise";
    expect(fk(url)).toBe(url);
  });
  it("does not rewrite Flipkart short links or links without an affiliate ID", () => {
    expect(fk("https://fkrt.it/abc")).toBeNull();
    expect(fk("https://dl.flipkart.com/s/abc")).toBeNull();
    expect(fk("https://www.flipkart.com/phone/p/itm1?pid=MOBGTAGPTB3VS24W")).toBeNull();
  });
  it("uses the stored Amazon link unchanged", () => {
    const url = "https://www.amazon.in/dp/B0ABCDEF12?tag=wise-21&linkCode=ll1";
    expect(az(url)).toBe(url);
  });
  it("replaces an Amazon short link only when its tag is known", () => {
    expect(az("https://amzn.to/3xyz")).toBe("https://www.amazon.in/dp/B0ABCDEF12?tag=wise-21");
    expect(az("https://amzn.to/3xyz", { trackingTag: null })).toBeNull();
  });
  it("rejects other hosts and http", () => {
    expect(az("https://example.com/dp/B0ABCDEF12")).toBeNull();
    expect(az("http://www.amazon.in/dp/B0ABCDEF12")).toBeNull();
  });
});
