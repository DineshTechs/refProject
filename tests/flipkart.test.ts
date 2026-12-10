import { describe, expect, it } from "vitest";
import { inspectFlipkartUrl, isFlipkartHost, withAffid } from "@/lib/flipkart/url";
import { mapFlipkartProduct } from "@/lib/flipkart/api";
import { comparePrices, type StoreOffer } from "@/lib/public/price-compare";

const PAGE = "https://www.flipkart.com/apple-iphone-15-black-128-gb/p/itm6ac6485515ae4?pid=MOBGTAGPTB3VS24W&lid=LSTMOB";

describe("Flipkart links", () => {
  it("reads the product id and affid from a product page link", () => {
    expect(inspectFlipkartUrl(`${PAGE}&affid=myid`)).toEqual({ valid: true, pid: "MOBGTAGPTB3VS24W", affid: "myid", isShortLink: false });
  });

  it("rejects non-product and non-Flipkart links", () => {
    expect(inspectFlipkartUrl("https://www.flipkart.com/mobiles").valid).toBe(false);
    expect(inspectFlipkartUrl("https://flipkart.com.evil.example/p/x?pid=MOBGTAGPTB3VS24W").valid).toBe(false);
    expect(inspectFlipkartUrl("https://www.amazon.in/dp/B08N5WRWNW").valid).toBe(false);
  });

  it("accepts short links without a product id", () => {
    expect(inspectFlipkartUrl("https://fkrt.it/abc123").isShortLink).toBe(true);
    expect(inspectFlipkartUrl("https://dl.flipkart.com/s/abc123").isShortLink).toBe(true);
  });

  it("adds an affid only when the link has none", () => {
    expect(new URL(withAffid(PAGE, "myid")).searchParams.get("affid")).toBe("myid");
    expect(new URL(withAffid(`${PAGE}&affid=other`, "myid")).searchParams.get("affid")).toBe("other");
  });

  it("only allows https Flipkart hosts for redirects", () => {
    expect(isFlipkartHost(PAGE)).toBe(true);
    expect(isFlipkartHost("http://www.flipkart.com/x")).toBe(false);
    expect(isFlipkartHost("https://evilflipkart.com/x")).toBe(false);
  });
});

describe("Flipkart API mapping", () => {
  it("uses the special price, then the selling price, and shows MRP only when higher", () => {
    const o = mapFlipkartProduct("MOBGTAGPTB3VS24W", {
      productBaseInfoV1: {
        title: "Phone",
        maximumRetailPrice: { amount: 79900, currency: "INR" },
        flipkartSellingPrice: { amount: 65999, currency: "INR" },
        flipkartSpecialPrice: { amount: 64999, currency: "INR" },
        inStock: true,
      },
    });
    expect(o).toMatchObject({ priceAmount: 64999, priceDisplay: "₹64,999", mrpDisplay: "₹79,900", inStock: true });
    const noSpecial = mapFlipkartProduct("X", { productBaseInfoV1: { flipkartSellingPrice: { amount: 500 }, maximumRetailPrice: { amount: 500 } } });
    expect(noSpecial).toMatchObject({ priceAmount: 500, mrpDisplay: null });
    expect(mapFlipkartProduct("X", {})).toBeNull();
  });
});

describe("price comparison", () => {
  const at = new Date();
  const amazon = (amount: number | null): StoreOffer => ({ store: "amazon", label: "Amazon.in", linkId: "a", price: amount === null ? null : { amount, display: `₹${amount}`, at } });
  const flipkart = (amount: number | null, inStock: boolean | null = true): StoreOffer => ({
    store: "flipkart",
    label: "Flipkart",
    linkId: "f",
    price: amount === null ? null : { amount, display: `₹${amount}`, at },
    inStock,
  });

  it("marks the lower price only when both stores have one", () => {
    const r = comparePrices([amazon(1000), flipkart(950)]);
    expect(r.bothPriced).toBe(true);
    expect(r.rows.map((x) => x.lowest)).toEqual([false, true]);
    expect(r.rows[0].difference).toBe(50);
  });

  it("marks nothing when Amazon has no API price (Check Price button instead)", () => {
    const r = comparePrices([amazon(null), flipkart(950)]);
    expect(r.bothPriced).toBe(false);
    expect(r.rows.every((x) => !x.lowest)).toBe(true);
  });

  it("marks nothing on a tie or when Flipkart is out of stock", () => {
    expect(comparePrices([amazon(950), flipkart(950)]).rows.every((x) => !x.lowest)).toBe(true);
    expect(comparePrices([amazon(1000), flipkart(950, false)]).rows.every((x) => !x.lowest)).toBe(true);
  });
});
