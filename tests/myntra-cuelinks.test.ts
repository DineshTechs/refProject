import { describe, expect, it } from "vitest";
import { cuelinksUrl, outboundUrl, parseCuelinksId, routedId, routedLinkStatus, showsMyntra, subIdOf, type LinkRoutes } from "@/lib/affiliate/route";
import { inspectMyntraUrl, isMyntraHost, myntraNameFromUrl } from "@/lib/myntra/url";
import { ScrapeBlockedError } from "@/lib/scraper/fetch-page";
import { fetchMyntraHtml, isMyntraHtml, parseMyntraProductHtml } from "@/lib/scraper/myntra-page";
import { cuelinksSettingsSchema, myntraSettingsSchema } from "@/lib/settings";
import { readProductText } from "@/lib/telegram/parse";

const MYNTRA = "https://www.myntra.com/tshirts/roadster/roadster-men-navy-printed-t-shirt/12345678/buy";
const FLIPKART = "https://www.flipkart.com/phone/p/itm1?pid=MOBGTAGPTB3VS24W";
const routes = (r: Partial<LinkRoutes> = {}): LinkRoutes => ({ cuelinksId: "98765", flipkart: true, myntra: true, flipkartId: "", myntraParams: "", subId: "product", myntraButtons: "always", ...r });
const fk = (url = FLIPKART) => ({ marketplace: "FLIPKART", url });
const my = { marketplace: "MYNTRA", url: MYNTRA };

describe("Myntra links", () => {
  it("reads the product number and drops everything else", () => {
    expect(inspectMyntraUrl(`${MYNTRA}?utm_source=x&skuId=1#a`)).toEqual({ valid: true, id: "12345678", page: MYNTRA, isShortLink: false });
    expect(inspectMyntraUrl("myntra.com/12345678")).toMatchObject({ id: "12345678", page: "https://www.myntra.com/12345678" });
    expect(inspectMyntraUrl("https://myntr.it/abc")).toMatchObject({ valid: true, isShortLink: true, id: null });
  });
  it("rejects lists and other sites", () => {
    expect(inspectMyntraUrl("https://www.myntra.com/tshirts").valid).toBe(false);
    expect(inspectMyntraUrl("https://myntra.com.evil.example/a/b/c/12345678/buy").valid).toBe(false);
    expect(isMyntraHost("https://evilmyntra.com/12345678")).toBe(false);
    expect(isMyntraHost("http://www.myntra.com/12345678")).toBe(false);
  });
  it("takes a name from the link", () => {
    expect(myntraNameFromUrl(MYNTRA)).toBe("Roadster Men Navy Printed T Shirt");
    expect(myntraNameFromUrl("https://www.myntra.com/12345678")).toBeNull();
  });
  it("is recognised in text shared to the bot", () => {
    expect(readProductText(`Check this out on Myntra: ${MYNTRA}`).inputs).toEqual([MYNTRA]);
  });
});

describe("Cuelinks", () => {
  it("accepts an ID or a link made in Cuelinks", () => {
    expect(parseCuelinksId(" 98765 ")).toBe("98765");
    expect(parseCuelinksId("11111cl22222")).toBe("11111CL22222");
    expect(parseCuelinksId("https://linksredirect.com/?cid=98765&source=linkkit&url=https%3A%2F%2Fwww.myntra.com")).toBe("98765");
    expect(parseCuelinksId("https://linksredirect.com/?pub_id=1CL2&url=x")).toBe("1CL2");
    expect(parseCuelinksId("https://evil.example/?cid=98765")).toBeNull();
    expect(parseCuelinksId("https://clnk.in/abcd")).toBeNull();
  });
  it("stores only the ID, and saving it again changes nothing", () => {
    const saved = cuelinksSettingsSchema.parse({ publisherId: "https://linksredirect.com/?cid=98765&url=x" });
    expect(saved.publisherId).toBe("98765");
    expect(cuelinksSettingsSchema.parse(saved)).toEqual(saved);
    expect(cuelinksSettingsSchema.parse({}).publisherId).toBe("");
    expect(cuelinksSettingsSchema.safeParse({ publisherId: "https://clnk.in/abcd" }).success).toBe(false);
    expect(myntraSettingsSchema.safeParse({ linkParams: "a=b&c=d" }).success).toBe(true);
    expect(myntraSettingsSchema.safeParse({ linkParams: "https://x" }).success).toBe(false);
  });
  it("wraps the store page once, with the product as sub ID", () => {
    const u = new URL(cuelinksUrl("98765", `${MYNTRA}?a=1&b=2`, "navy-tee"));
    expect(u.origin).toBe("https://linksredirect.com");
    expect(Object.fromEntries(u.searchParams)).toEqual({ cid: "98765", source: "linkkit", subid: "navy-tee", url: `${MYNTRA}?a=1&b=2` });
    expect(new URL(cuelinksUrl("1CL2", MYNTRA)).searchParams.get("pub_id")).toBe("1CL2");
  });
});

describe("choices for clicks and buttons", () => {
  it("names the product, the button too, or nothing", () => {
    expect(subIdOf("product", "navy-tee", "buy-box")).toBe("navy-tee");
    expect(subIdOf("button", "navy-tee", "buy-box")).toBe("navy-tee_buy-box");
    expect(subIdOf("button", "navy-tee", null)).toBe("navy-tee");
    expect(subIdOf("button", "x".repeat(90), "p".repeat(40))).toBe(`${"x".repeat(34)}_${"p".repeat(25)}`);
    expect(subIdOf("none", "navy-tee", "buy-box")).toBeNull();
  });
  it("hides Myntra buttons as chosen", () => {
    expect(showsMyntra(routes({ cuelinksId: "" }))).toBe(true);
    expect(showsMyntra(routes({ myntraButtons: "never" }))).toBe(false);
    expect(showsMyntra(routes({ myntraButtons: "earning" }))).toBe(true);
    expect(showsMyntra(routes({ myntraButtons: "earning", cuelinksId: "" }))).toBe(false);
    expect(showsMyntra(routes({ myntraButtons: "earning", cuelinksId: "", myntraParams: "a=b" }))).toBe(true);
  });
});

describe("where a click goes", () => {
  const target = (url: string) => new URL(url).searchParams.get("url");
  it("sends Flipkart and Myntra through Cuelinks without another program's ID", () => {
    expect(target(outboundUrl(my, routes()))).toBe(MYNTRA);
    expect(target(outboundUrl(fk(`${FLIPKART}&affid=me&affExtParam1=x`), routes()))).toBe(FLIPKART);
    expect(target(outboundUrl(fk("https://dl.flipkart.com/dl/phone/p/itm1?pid=MOBGTAGPTB3VS24W&affid=me"), routes()))).toBe(FLIPKART);
    expect(routedId(my, routes())).toBe("cuelinks-98765");
  });
  it("never changes Amazon links", () => {
    const url = "https://www.amazon.in/dp/B0ABCDEF12?tag=wise-21";
    expect(outboundUrl({ marketplace: "IN", url }, routes({ flipkartId: "me", myntraParams: "a=b" }), "x")).toBe(url);
  });
  it("switches a store back to the own ID when its toggle is off", () => {
    const r = routes({ flipkart: false, myntra: false, flipkartId: "me", myntraParams: "aff=me" });
    expect(outboundUrl(fk(), r)).toBe(`${FLIPKART}&affid=me`);
    expect(outboundUrl(fk(`${FLIPKART}&affid=team`), r)).toBe(`${FLIPKART}&affid=team`);
    expect(outboundUrl(my, r)).toBe(`${MYNTRA}?aff=me`);
    expect(routedId(fk(), r)).toBe("me");
  });
  it("leaves links alone while nothing is set up", () => {
    const r = routes({ cuelinksId: "" });
    expect(outboundUrl(fk(`${FLIPKART}&affid=me`), r)).toBe(`${FLIPKART}&affid=me`);
    expect(outboundUrl(my, r)).toBe(MYNTRA);
  });
  it("keeps Flipkart short links as they are", () => {
    expect(outboundUrl(fk("https://fkrt.it/abc"), routes({ flipkartId: "me" }))).toBe("https://fkrt.it/abc");
    expect(routedId(fk("https://fkrt.it/abc"), routes({ flipkartId: "me" }))).toBeNull();
  });
  it("says whether a link can earn", () => {
    expect(routedLinkStatus(my, routes()).status).toBe("ACTIVE");
    expect(routedLinkStatus(my, routes({ cuelinksId: "" })).status).toBe("MISSING_TAG");
    expect(routedLinkStatus(fk(), routes()).status).toBe("ACTIVE");
    expect(routedLinkStatus(fk(), routes({ flipkart: false })).status).toBe("MISSING_TAG");
    expect(routedLinkStatus(fk(), routes({ flipkart: false, flipkartId: "me" })).status).toBe("ACTIVE");
  });
});

const img = (n: string) => ({ src: `http://assets.myntassets.com/h_($height),q_($qualityPercentage),w_($width)/v1/assets/images/${n}.jpg` });
const pdpData = {
  id: 12345678,
  name: "Roadster Men Navy Printed T-shirt",
  brand: { name: "Roadster" },
  baseColour: "Navy Blue",
  price: { mrp: 999, discounted: 399 },
  analytics: { masterCategory: "Apparel", subCategory: "Topwear", articleType: "Tshirts" },
  articleAttributes: { Fabric: "Cotton", "Sleeve Length": "Short Sleeves", Occasion: "NA" },
  media: { albums: [{ name: "size", images: [img("chart")] }, { name: "default", images: [img("front"), img("back"), img("front")] }] },
  productDetails: [
    { title: "Product Details", description: "<p>Navy printed T-shirt</p><ul><li>Round neck</li><li>Flat 50% off today, ₹399</li></ul>" },
    { title: "Size & Fit", description: "The model is wearing a size M" },
    { title: "Material & Care", description: "100% Cotton<br>Machine wash {cold}" },
  ],
};
const page = (data: object) => `<html><head><title>Buy Roadster</title><link rel="canonical" href="${MYNTRA.replace("/buy", "/buy")}"></head><body><script>window.__myx = ${JSON.stringify({ pdpData: data })};window.x={}</script><img src="https://assets.myntassets.com/a.png"></body></html>`;

describe("Myntra product page", () => {
  it("reads the details but no price", () => {
    const p = parseMyntraProductHtml(page(pdpData));
    expect(p).toMatchObject({ asin: "12345678", title: "Roadster Men Navy Printed T-shirt", brand: "Roadster", page: MYNTRA, breadcrumb: ["Apparel", "Topwear", "Tshirts"] });
    expect(p.features).toEqual(["Navy printed T-shirt", "Round neck", "100% Cotton", "Machine wash {cold}"]);
    expect(p.specs).toEqual([{ name: "Fabric", value: "Cotton" }, { name: "Sleeve Length", value: "Short Sleeves" }, { name: "Colour", value: "Navy Blue" }]);
    expect(p.images).toHaveLength(2);
    expect(p.images[0]).toBe("https://assets.myntassets.com/h_1080,q_85,w_810/v1/assets/images/front.jpg");
    expect(JSON.stringify(p)).not.toMatch(/399|999/);
    expect(isMyntraHtml(page(pdpData))).toBe(true);
  });
  it("falls back to structured data", () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"Puma Shoes","brand":{"name":"Puma"},"image":"https://assets.myntassets.com/h_1440,q_90,w_1080/v1/assets/images/s.jpg"}</script><link rel="canonical" href="${MYNTRA}">`;
    expect(parseMyntraProductHtml(html)).toMatchObject({ asin: "12345678", title: "Puma Shoes", brand: "Puma" });
  });
  it("recognises a block page", () => {
    expect(() => parseMyntraProductHtml("<html><head><title>Site Maintenance</title></head></html>")).toThrow(ScrapeBlockedError);
  });
  it("treats a dropped connection as being blocked, so the page source can be pasted", async () => {
    const drop = (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch;
    await expect(fetchMyntraHtml(MYNTRA, drop)).rejects.toThrow(ScrapeBlockedError);
  });
});
