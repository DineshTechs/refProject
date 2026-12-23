import { describe, expect, it, vi } from "vitest";
import { flipkartPageUrl } from "@/lib/flipkart/url";
import { ScrapeBlockedError } from "@/lib/scraper/fetch-page";
import { flipkartListUrl, parseFlipkartList } from "@/lib/scraper/flipkart-list";
import { fetchFlipkartHtml, flipkartUrlOf, isFlipkartHtml, parseFlipkartProductHtml } from "@/lib/scraper/flipkart-page";
import { listItemSchema, storeQuerySchema } from "@/lib/scraper/query-schema";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn(), getSecret: vi.fn() }));
const { mapFlipkartSearch } = await import("@/lib/flipkart/api");

const PHONE = "MOBH1234ABCDEFGH";
const SHOE = "SHOG1234ABCDEFGH";
const AD = "MOBADADADADADADA";
const img = (n: string, alt: string) => `<img src="https://rukminim2.flixcart.com/image/312/312/xif0q/${n}.jpeg?q=70" alt="${alt}">`;

const LIST = `<html><body>
<div data-id="${AD}"><a href="/paid-phone/p/itmaaa?pid=${AD}&lid=1">${img("ad", "Paid Phone (Red, 64 GB)")}<div>Paid Phone (Red, 64 GB)</div></a><span>Ad</span></div>
<div data-id="${PHONE}"><a class="x1" href="/samsung-galaxy-m15/p/itmbbb?pid=${PHONE}&amp;lid=LST1&amp;srno=s_1_1"><div>${img("m15", "Samsung Galaxy M15 (Blue, 128 GB)")}</div>
  <span>Add to Compare</span><div>Samsung Galaxy M15 (Blue, 128 GB)</div><span>4.3</span><span>12,345 Ratings &amp; 900 Reviews</span>
  <ul><li>6 GB RAM | 128 GB ROM</li><li>6000 mAh Battery</li><li>Bank Offer 5% cashback</li></ul><div>₹11,999</div><div>Free delivery</div></a></div>
<div data-id="${SHOE}"><a href="/puma-dazzler-v2-shoes/p/itmccc?pid=${SHOE}">${img("shoe", "")}</a><div>Puma</div><a title="Dazzler V2 Running Shoes For Men" href="/puma-dazzler-v2-shoes/p/itmccc?pid=${SHOE}">Dazzler V2 Running Sho...</a><a href="/puma-dazzler-v2-shoes/p/itmccc?pid=${SHOE}"><div>₹1,499</div></a></div>
<a href="/all/~cs-abc/pr?sid=abc">More shoes here</a><a href="https://evil.example/x/p/itm?pid=${PHONE}">Not Flipkart at all</a></body></html>`;

const state = {
  pageDataV4: {
    page: {
      data: {
        10001: [{ widget: { data: { multimediaComponents: [{ value: { contentType: "IMAGE", url: "http://rukmini1.flixcart.com/image/{@width}/{@height}/xif0q/m15-a.jpeg?q={@quality}" } }, { value: { contentType: "VIDEO", url: "https://v" } }] } } }],
        10002: [{ widget: { data: { highlights: { value: { text: ["6 GB RAM | 128 GB ROM", "6000 mAh Battery", "Get extra 10% off, price ₹999"] } } } } }],
        10005: [
          {
            widget: {
              data: {
                renderableComponents: [
                  { value: { key: "General", attributes: [{ name: "Model Name", values: ["Galaxy M15"] }, { name: "Color", values: ["Blue"] }, { name: "Maximum Retail Price", values: ["₹15,999"] }] } },
                  { value: { key: "Battery", attributes: [{ name: "Battery Capacity", values: ["6000 mAh"] }, { name: "BEE Star Rating", values: ["5"] }] } },
                ],
              },
            },
          },
          { widget: { data: { products: [{ media: { images: [{ url: "http://rukmini1.flixcart.com/image/{@width}/{@height}/other.jpeg" }] } }] } } },
        ],
      },
    },
  },
};
const PRODUCT = `<html><head><title>Samsung Galaxy M15 Price in India</title><link rel="canonical" href="https://www.flipkart.com/samsung-galaxy-m15/p/itmbbb">
<script type="application/ld+json">[{"@type":"Product","name":"Samsung Galaxy M15 (Blue, 128 GB)","brand":{"@type":"Brand","name":"Samsung"},"image":"https://rukminim2.flixcart.com/image/416/416/xif0q/m15-a.jpeg?q=70","description":"A phone with a big battery.","offers":{"price":11999}}]</script>
<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"item":{"name":"Home"}},{"item":{"name":"Mobiles"}}]}</script></head>
<body><h1><span>Samsung Galaxy M15 (Blue, ... more</span></h1><div>₹11,999</div><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script><a href="/x?pid=${PHONE}">x</a></body></html>`;

describe("Flipkart list pages", () => {
  it("reads products without ads, prices or repeats, and adds the brand fashion cards show apart", () => {
    expect(parseFlipkartList(LIST)).toEqual([
      {
        asin: PHONE,
        title: "Samsung Galaxy M15 (Blue, 128 GB)",
        image: "https://rukminim2.flixcart.com/image/832/832/xif0q/m15.jpeg?q=70",
        url: `https://www.flipkart.com/samsung-galaxy-m15/p/itmbbb?pid=${PHONE}`,
        features: ["6 GB RAM | 128 GB ROM", "6000 mAh Battery"],
      },
      {
        asin: SHOE,
        title: "Puma Dazzler V2 Running Shoes For Men",
        image: "https://rukminim2.flixcart.com/image/832/832/xif0q/shoe.jpeg?q=70",
        url: `https://www.flipkart.com/puma-dazzler-v2-shoes/p/itmccc?pid=${SHOE}`,
      },
    ]);
    expect(parseFlipkartList("")).toEqual([]);
  });

  it("only gives items the import accepts, and refuses a link to another product or site", () => {
    const items = parseFlipkartList(LIST);
    for (const i of items) expect(listItemSchema.parse(i)).toEqual(i);
    expect(listItemSchema.safeParse({ ...items[0], url: items[1].url }).success).toBe(false);
    expect(listItemSchema.safeParse({ ...items[0], url: `https://evil.example/p/itm?pid=${PHONE}` }).success).toBe(false);
    expect(listItemSchema.safeParse({ ...items[0], image: "https://evil.example/a.jpg" }).success).toBe(false);
  });

  it("builds search URLs and checks queries per store", () => {
    expect(flipkartListUrl({ kind: "search", keyword: " room heater ", sort: "best" })).toBe("https://www.flipkart.com/search?q=room+heater&sort=popularity");
    expect(flipkartListUrl({ kind: "trend", trend: "new", department: "laptops" }, 2)).toBe("https://www.flipkart.com/search?q=laptops&sort=recency_desc&page=2");
    const ok = (store: string, query: object) => storeQuerySchema.safeParse({ store, query }).success;
    expect(ok("flipkart", { kind: "search", keyword: "heater", sort: "new" })).toBe(true);
    expect(ok("flipkart", { kind: "trend", trend: "trending", department: "laptops" })).toBe(false);
    expect(ok("amazon", { kind: "trend", trend: "trending", department: "laptops" })).toBe(false);
  });

  it("maps the official search API under either list name", () => {
    const row = { productBaseInfoV1: { title: "Samsung Galaxy M15", productUrl: `https://dl.flipkart.com/dl/samsung/p/itmbbb?pid=${PHONE}&affid=me`, imageUrls: { "400x400": "https://rukminim1.flixcart.com/image/400/400/a.jpeg" } }, categorySpecificInfoV1: { keySpecs: ["6 GB RAM"] } };
    const want = [{ asin: PHONE, title: "Samsung Galaxy M15", image: "https://rukminim1.flixcart.com/image/832/832/a.jpeg", url: `https://www.flipkart.com/samsung/p/itmbbb?pid=${PHONE}`, features: ["6 GB RAM"] }];
    expect(mapFlipkartSearch({ productInfoList: [row, row] })).toEqual(want);
    expect(mapFlipkartSearch({ products: [row] })).toEqual(want);
    expect(mapFlipkartSearch(null)).toEqual([]);
  });
});

describe("Flipkart product pages", () => {
  it("reads the details and leaves out prices and other products", () => {
    expect(parseFlipkartProductHtml(PRODUCT, PHONE)).toEqual({
      asin: PHONE,
      title: "Samsung Galaxy M15 (Blue, 128 GB)",
      brand: "Samsung",
      description: "A phone with a big battery.",
      features: ["6 GB RAM | 128 GB ROM", "6000 mAh Battery"],
      images: ["https://rukmini1.flixcart.com/image/832/832/xif0q/m15-a.jpeg?q=70"],
      specs: [
        { name: "Model Name", value: "Galaxy M15" },
        { name: "Color", value: "Blue" },
        { name: "Battery Capacity", value: "6000 mAh" },
        { name: "BEE Star Rating", value: "5" },
      ],
      breadcrumb: ["Mobiles"],
    });
    expect(flipkartUrlOf(PRODUCT)).toBe("https://www.flipkart.com/samsung-galaxy-m15/p/itmbbb");
    expect(isFlipkartHtml(PRODUCT)).toBe(true);
    expect(isFlipkartHtml('<span id="productTitle">x</span> flixcart.com')).toBe(false);
  });

  it("falls back to the visible specification rows", () => {
    const table = `<h1>Orpat Room Heater</h1><table><tr><td>Brand</td><td><ul><li>Orpat</li></ul></td></tr><tr><td>Power</td><td>2000 W</td></tr></table>`;
    expect(parseFlipkartProductHtml(table)).toMatchObject({ asin: null, brand: "Orpat", specs: [{ name: "Brand", value: "Orpat" }, { name: "Power", value: "2000 W" }] });
    const divs = `<h1>Orpat Room Heater</h1><div><div><div>Specifications</div></div><div>${[["Brand", "Orpat"], ["Power", "2000 W"], ["Color", "White"]].map(([n, v]) => `<div><div>${n}</div><div>${v}</div></div>`).join("")}</div></div>`;
    expect(parseFlipkartProductHtml(divs).specs).toEqual([{ name: "Brand", value: "Orpat" }, { name: "Power", value: "2000 W" }, { name: "Color", value: "White" }]);
  });

  it("reports a bot check", async () => {
    expect(() => parseFlipkartProductHtml("<title>Access Denied</title>")).toThrow(ScrapeBlockedError);
    const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
    await expect(fetchFlipkartHtml("https://www.flipkart.com/search?q=x", reply("", 529))).rejects.toBeInstanceOf(ScrapeBlockedError);
    await expect(fetchFlipkartHtml("https://www.flipkart.com/search?q=x", reply("<title>Are you a human?</title>"))).rejects.toBeInstanceOf(ScrapeBlockedError);
    expect(await fetchFlipkartHtml("https://www.flipkart.com/search?q=x", reply(LIST))).toBe(LIST);
  });

  it("cleans product links", () => {
    expect(flipkartPageUrl(`https://dl.flipkart.com/dl/a-b/p/itm1?pid=${PHONE}&affid=x&lid=2`)).toBe(`https://www.flipkart.com/a-b/p/itm1?pid=${PHONE}`);
    expect(flipkartPageUrl("https://www.flipkart.com/search?q=x")).toBeNull();
    expect(flipkartPageUrl("https://evil.example/a/p/itm1")).toBeNull();
  });
});
