import { describe, expect, it } from "vitest";
import { idFromUrl, idKey, normalizeAffiliateId, retagUrl, storeOfMarketplace } from "@/lib/affiliate/ids";

const FK = "https://www.flipkart.com/apple-iphone-15-black-128-gb/p/itm6ac6485515ae4?pid=MOBGTAGPTB3VS24W&lid=LSTMOB";

describe("affiliate IDs", () => {
  it("tells the store from the link marketplace", () => {
    expect(storeOfMarketplace("FLIPKART")).toBe("FLIPKART");
    expect(storeOfMarketplace("IN")).toBe("AMAZON");
  });

  it("validates IDs per store", () => {
    expect(normalizeAffiliateId("AMAZON", " name-21 ")).toBe("name-21");
    expect(normalizeAffiliateId("AMAZON", "bad tag")).toBeNull();
    expect(normalizeAffiliateId("FLIPKART", "my.id_1")).toBe("my.id_1");
    expect(normalizeAffiliateId("FLIPKART", "x")).toBeNull();
  });

  it("reads the ID from a link", () => {
    expect(idFromUrl("AMAZON", "https://www.amazon.in/dp/B08N5WRWNW?tag=abc-21")).toBe("abc-21");
    expect(idFromUrl("FLIPKART", `${FK}&affid=me`)).toBe("me");
    expect(idFromUrl("FLIPKART", FK)).toBeNull();
  });

  it("replaces the ID and keeps the rest of the link", () => {
    const a = retagUrl("AMAZON", "https://www.amazon.in/dp/B08N5WRWNW?tag=old-21&th=1", "new-21");
    expect(a.ok && new URL(a.url).searchParams.get("tag")).toBe("new-21");
    expect(a.ok && new URL(a.url).searchParams.get("th")).toBe("1");
    const f = retagUrl("FLIPKART", `${FK}&affid=old`, "new");
    expect(f.ok && new URL(f.url).searchParams.get("affid")).toBe("new");
    expect(f.ok && new URL(f.url).searchParams.get("pid")).toBe("MOBGTAGPTB3VS24W");
  });

  it("refuses short links it can't edit", () => {
    expect(retagUrl("AMAZON", "https://amzn.to/3abcd", "x-21")).toEqual({ ok: false, reason: "short-link" });
    expect(retagUrl("FLIPKART", "https://fkrt.it/abc123", "x")).toEqual({ ok: false, reason: "short-link" });
  });

  it("matches IDs without case", () => {
    expect(idKey("AMAZON", "Name-21")).toBe(idKey("AMAZON", "name-21"));
    expect(idKey("AMAZON", "a")).not.toBe(idKey("FLIPKART", "a"));
  });
});
