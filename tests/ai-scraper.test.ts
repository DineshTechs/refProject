import { describe, expect, it, vi } from "vitest";
import { factsFromTitle, listPageUrl, parseAmazonList } from "@/lib/scraper/amazon-list";
import { fetchAmazonListHtml, ScrapeBlockedError } from "@/lib/scraper/amazon-page";
import { listItemSchema, storeQuerySchema } from "@/lib/scraper/query-schema";
import { permissionForPath } from "@/lib/auth/permissions";

vi.mock("@/lib/db", () => ({ db: {} }));
const { parseWebFacts } = await import("@/lib/ai/web-research");

const img = (id: string, alt: string) => `<img class="s-image" src="https://m.media-amazon.com/images/I/${id}._AC_UL320_.jpg" alt="${alt}">`;

const SEARCH = `<html><body>
<div data-component-type="s-search-result" data-asin="B0ADADADAD"><span class="puis-sponsored-label-text">Sponsored</span>
  <a href="/sspa/click?url=%2Fdp%2FB0ADADADAD">${img("ad", "Sponsored Ad - Paid Heater 2000W")}</a><h2>Paid Heater 2000W</h2></div>
<div data-component-type="s-search-result" data-asin="B0AAAAAAA1"><a href="/Orpat/dp/B0AAAAAAA1/ref=sr_1_1">${img("61orp", "Orpat OEH-1220 2000-Watt Fan Heater (White)")}</a>
  <h2>Orpat</h2><h2 aria-label="Orpat OEH-1220 2000-Watt Fan Heater (White)"><span>Orpat OEH-1220 2000-Watt &amp; Fan Heater</span></h2>
  <a href="/dp/B0AAAAAAA1#customerReviews">12,345</a><span class="a-price-whole">1,299</span></div>
<div data-component-type="s-search-result" data-asin=""><h2>Related searches here</h2></div>
<div data-component-type="s-search-result" data-asin="B0AAAAAAA2"><a href="/dp/B0AAAAAAA2">${img("71baj", "Bajaj Majesty RX10 Heat Convector")}</a><h2>Bajaj Majesty RX10 Heat Convector</h2></div>
</body></html>`;

const CHART = `<div id="gridItemRoot"><a href="/boAt-Airdopes/dp/B0CCCCCCC1/ref=zg_bs"><img src="https://images-eu.ssl-images-amazon.com/images/I/51x._AC_UL300_SR300,200_.jpg" alt="boAt Airdopes 141, 42H Playtime"></a>
<a href="/boAt-Airdopes/dp/B0CCCCCCC1/ref=zg_bs"><span>boAt Airdopes 141, 42H Playtime, ENx Mic</span></a>
<a href="/product-reviews/B0CCCCCCC1"><span>4.1 out of 5 stars</span></a><a href="/dp/B0CCCCCCC1"><span>₹999.00</span></a></div>
<a href="https://www.amazon.in/dp/B0CCCCCCC2?psc=1">Noise Buds VS104 with 45H Playtime</a><a href="/dp/B0CCCCCCC3"><img src="https://m.media-amazon.com/images/I/x.jpg" alt=""></a>`;

describe("Amazon list pages", () => {
  it("reads search results without ads, prices or repeats", () => {
    expect(parseAmazonList(SEARCH)).toEqual([
      { asin: "B0AAAAAAA1", title: "Orpat OEH-1220 2000-Watt Fan Heater (White)", image: "https://m.media-amazon.com/images/I/61orp.jpg" },
      { asin: "B0AAAAAAA2", title: "Bajaj Majesty RX10 Heat Convector", image: "https://m.media-amazon.com/images/I/71baj.jpg" },
    ]);
  });

  it("reads charts and copied pages from their product links", () => {
    expect(parseAmazonList(CHART)).toEqual([
      { asin: "B0CCCCCCC1", title: "boAt Airdopes 141, 42H Playtime, ENx Mic", image: "https://images-eu.ssl-images-amazon.com/images/I/51x.jpg" },
      { asin: "B0CCCCCCC2", title: "Noise Buds VS104 with 45H Playtime", image: null },
    ]);
    expect(parseAmazonList("")).toEqual([]);
    expect(parseAmazonList("<p>nothing</p>")).toEqual([]);
  });

  it("only gives items the import accepts", () => {
    for (const i of [...parseAmazonList(SEARCH), ...parseAmazonList(CHART)]) expect(listItemSchema.safeParse(i).success).toBe(true);
    expect(listItemSchema.safeParse({ asin: "B0AAAAAAA1", title: "x", image: "https://evil.example/media-amazon.com/a.jpg" }).success).toBe(false);
  });

  it("builds list URLs", () => {
    const host = "www.amazon.in";
    expect(listPageUrl(host, { kind: "search", keyword: " room heater ", sort: "best" })).toBe("https://www.amazon.in/s?k=room+heater&s=exact-aware-popularity-rank");
    expect(listPageUrl(host, { kind: "search", keyword: "a&b=c", sort: "featured" }, 2)).toBe("https://www.amazon.in/s?k=a%26b%3Dc&page=2");
    expect(listPageUrl(host, { kind: "trend", trend: "trending", department: "" })).toBe("https://www.amazon.in/gp/movers-and-shakers");
    expect(listPageUrl(host, { kind: "trend", trend: "bestsellers", department: "kitchen" }, 2)).toBe("https://www.amazon.in/gp/bestsellers/kitchen?pg=2");
    expect(storeQuerySchema.safeParse({ store: "amazon", query: { kind: "trend", trend: "trending", department: "../x" } }).success).toBe(false);
  });

  it("reports a robot check", async () => {
    const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
    await expect(fetchAmazonListHtml("https://www.amazon.in/s?k=x", reply('<form action="/errors/validateCaptcha">'))).rejects.toBeInstanceOf(ScrapeBlockedError);
    await expect(fetchAmazonListHtml("https://www.amazon.in/s?k=x", reply("", 503))).rejects.toBeInstanceOf(ScrapeBlockedError);
    await expect(fetchAmazonListHtml("https://www.amazon.in/s?k=x", reply(SEARCH))).resolves.toContain("Orpat");
  });
});

describe("details without the product page", () => {
  it("splits facts out of the title and adds nothing", () => {
    expect(factsFromTitle("boAt Rockerz 450, 15 HRS Battery, 40mm Drivers | Padded Ear Cushions (Luscious Black)")).toEqual([
      "boAt Rockerz 450",
      "15 HRS Battery",
      "40mm Drivers",
      "Padded Ear Cushions",
      "Luscious Black",
    ]);
    expect(factsFromTitle("Power Bank 20,000mAh")).toEqual(["Power Bank 20,000mAh"]);
  });

  it("accepts web facts only with sources, and drops prices", () => {
    const answer = 'Here it is: {"found": true, "brand": "boAt", "features": ["40mm drivers", "Costs ₹1,499"], "specs": [{"name": "Battery", "value": "15 h"}, {"name": "Price", "value": "1499"}, null]}';
    expect(parseWebFacts(answer, ["https://www.boat-lifestyle.com/x"])).toEqual({
      brand: "boAt",
      features: ["40mm drivers"],
      specs: [{ name: "Battery", value: "15 h" }],
      sources: ["https://www.boat-lifestyle.com/x"],
    });
    expect(parseWebFacts(answer, [])).toBeNull();
    expect(parseWebFacts('{"found": false, "features": [], "specs": []}', ["https://a.example"])).toBeNull();
    expect(parseWebFacts("no json", ["https://a.example"])).toBeNull();
  });
});

it("the page needs the products permission", () => expect(permissionForPath("/admin/ai-scraper")).toBe("products"));
