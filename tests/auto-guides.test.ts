import { describe, expect, it, vi } from "vitest";
import { cleanProse } from "@/lib/ai/validate";
import { mapFlipkartSearch } from "@/lib/flipkart/api";
import { budgetMask, budgetOf, isPlainTopic, parseTopic, titleTopic, topicKey, topicSlug, topicTitle } from "@/lib/guides/topic";
import { matchModels, namesModel, readPictures, readStoreLinks, storeLink } from "@/lib/guides/web-products";
import { listPageUrl } from "@/lib/scraper/amazon-list";
import { flipkartListUrl } from "@/lib/scraper/flipkart-list";
import { listPrices, withinBudget } from "@/lib/scraper/list-prices";

vi.mock("@/lib/db", () => ({ db: {} }));
const { parseTopics } = await import("@/lib/ai/guide-research");
const { fetchSourcePage, isPublicAddress } = await import("@/lib/guides/source-pages");

describe("budget topics", () => {
  it("reads the product and budget people type", () => {
    expect(parseTopic("best tab under 15000")).toEqual({ product: "tab", budget: 15000 });
    expect(parseTopic("Top 10 best gaming laptops in India under ₹50,000 (2026)")).toEqual({ product: "gaming laptops", budget: 50000 });
    expect(parseTopic("gaming phones below 20k")).toEqual({ product: "gaming phones", budget: 20000 });
    expect(parseTopic("laptops under 1.5 lakh")).toEqual({ product: "laptops", budget: 150000 });
    expect(parseTopic("earbuds under Rs. 2,000.")).toEqual({ product: "earbuds", budget: 2000 });
  });

  it("does not take other limits for a budget", () => {
    for (const t of ["best laptops for students", "suitcase under 500 kg", "heater under 1500 watts", "heater under 1500W", "under 15000", "phones under 50"]) expect(parseTopic(t)).toBeNull();
  });

  it("builds the title and address, and reads the budget back from the title", () => {
    const t = { product: "gaming laptops", budget: 150000 };
    expect(topicTitle(t)).toBe("Best gaming laptops under ₹1,50,000");
    expect(topicSlug(t)).toBe("best-gaming-laptops-under-150000");
    expect(budgetOf(topicTitle(t))).toBe(150000);
  });

  it("reads a title typed in the guide editor, with or without a budget", () => {
    expect(titleTopic("Best air fryers for small families")).toEqual({ product: "air fryers for small families", budget: null });
    expect(titleTopic("Under 15000: which tablet to buy")).toMatchObject({ budget: 15000 });
    expect(topicTitle({ product: "air fryers", budget: null })).toBe("Best air fryers");
    expect(isPlainTopic("best tab under 15000")).toBe(true);
    expect(isPlainTopic("best phones under 20000 for seniors")).toBe(false);
    expect(isPlainTopic("best air fryers")).toBe(false);
  });

  it("sees the same topic in other words", () => {
    const key = (product: string, budget = 20000) => topicKey({ product, budget });
    expect(key("Gaming Phones")).toBe(key("gaming smartphone"));
    expect(key("tab")).toBe(key("tablets"));
    expect(key("smart watches")).toBe(key("smart watch"));
    expect(key("gaming phones")).not.toBe(key("phones"));
    expect(key("phones")).not.toBe(key("phones", 15000));
  });

  it("keeps usable topics from an AI answer, without repeats or covered ones", () => {
    const raw = [
      { product: "Best tablets", budget: 15000, why: "<b>Exams</b> are near" },
      { product: "tab", budget: "15000", why: "" },
      { product: "gaming phones", budget: 20000, why: "" },
      { product: "", budget: 500 },
      { product: "soap", budget: 5 },
      null,
    ];
    expect(parseTopics(raw, new Set([topicKey({ product: "gaming phone", budget: 20000 })]))).toEqual([{ product: "tablets", budget: 15000, why: "Exams are near" }]);
    expect(parseTopics("nonsense")).toEqual([]);
  });
});

describe("the budget in generated text", () => {
  const run = (s: string) => {
    const m = budgetMask(20000);
    return m.show(cleanProse(m.hide(s), "").text);
  };
  it("keeps the guide's own budget", () => {
    expect(run("This guide covers gaming phones under ₹20,000. Under Rs 20000 you can expect a fast chip.")).toBe(
      "This guide covers gaming phones under ₹20,000. Under ₹20,000 you can expect a fast chip.",
    );
  });
  it("still removes other prices and price claims about a product", () => {
    expect(run("Good for games. It costs ₹18,999.")).toBe("Good for games.");
    expect(run("Good for games. The Alpha 5 is priced under ₹20,000.")).toBe("Good for games.");
    expect(run("Good for games. Phones under ₹25,000 are faster.")).toBe("Good for games.");
  });
});

describe("store lists within a budget", () => {
  const price = { min: 6000, max: 15000 };
  it("asks each store for its own price filter", () => {
    const amazon = new URL(listPageUrl("www.amazon.in", { kind: "search", keyword: "tablets", sort: "featured", price }));
    expect(amazon.searchParams.get("rh")).toBe("p_36:600000-1500000");
    const flipkart = new URL(flipkartListUrl({ kind: "search", keyword: "tablets", sort: "featured", price }));
    expect(flipkart.searchParams.getAll("p[]")).toEqual(["facets.price_range.from=6000", "facets.price_range.to=15000"]);
  });

  const LIST = `<a href="/x/dp/B0AAAAAAA1"><h2>Alpha Tab 10</h2></a><a href="/x/dp/B0AAAAAAA1"><span>₹14,999</span><span>₹14,999</span> M.R.P: <span>₹22,999</span></a>
    <a href="/x/dp/B0AAAAAAA2">Beta Tab 11</a><a href="/x/dp/B0AAAAAAA2"><span>₹18,499</span></a>
    <a href="/x/dp/B0AAAAAAA3">Gamma Tab without a price</a>
    <a href="/alpha/p/itm1?pid=TABAAAAAAAAAAAA1"><div>Alpha</div><div>₹19,999</div><div>₹12,999</div><div>Upto ₹5,000 Off</div></a>`;
  it("reads current prices, not the MRP", () => {
    expect(Object.fromEntries(listPrices(LIST))).toEqual({ B0AAAAAAA1: 14999, B0AAAAAAA2: 18499, TABAAAAAAAAAAAA1: 12999 });
  });
  it("leaves out products above the budget", () => {
    const items = ["B0AAAAAAA1", "B0AAAAAAA2", "B0AAAAAAA3"].map((asin) => ({ asin, title: asin, image: null }));
    expect(withinBudget(items, LIST, 15000).map((i) => i.asin)).toEqual(["B0AAAAAAA1", "B0AAAAAAA3"]);
  });

  it("filters Flipkart API results by the API's own price", () => {
    const row = (pid: string, amount: number) => ({ productBaseInfoV1: { title: `Tab ${pid}`, productUrl: `https://www.flipkart.com/tab/p/itm1?pid=${pid}`, flipkartSellingPrice: { amount, currency: "INR" } } });
    const body = { products: [row("TABAAAAAAAAAAAA1", 12000), row("TABAAAAAAAAAAAA2", 16000), row("TABAAAAAAAAAAAA3", 900)] };
    expect(mapFlipkartSearch(body, price).map((i) => i.asin)).toEqual(["TABAAAAAAAAAAAA1"]);
    expect(mapFlipkartSearch(body)).toHaveLength(3);
  });
});

describe("ASINs from web search results", () => {
  it("matches a model only to itself", () => {
    expect(namesModel("Redmi Note 14 5G", "Redmi Note 14 5G (Titan Black, 8GB RAM, 128GB)")).toBe(true);
    expect(namesModel("Redmi Note 14", "Redmi Note 14 Pro 5G (8GB RAM)")).toBe(false);
    expect(namesModel("Redmi Note 14 Pro", "Redmi Note 14 (8GB RAM)")).toBe(false);
    expect(namesModel("Redmi Note 14", "Tempered Glass for Redmi Note 14")).toBe(false);
    expect(namesModel("Samsung Galaxy Tab A9+", "Samsung Galaxy Tab A9 Plus 27.94 cm")).toBe(true);
    expect(namesModel("Samsung Galaxy Tab A9", "Samsung Galaxy Tab A9+ 27.94 cm")).toBe(false);
    expect(namesModel("Redmi", "Redmi Note 14")).toBe(false);
  });

  it("reads products from store links and nothing else", () => {
    expect(storeLink("https://www.amazon.in/Redmi-Pad-SE/dp/B0CCCCCCC1/ref=x?tag=someone-21")).toEqual({ asin: "B0CCCCCCC1", label: "Redmi Pad SE" });
    expect(storeLink("https://www.flipkart.com/redmi-pad-se/p/itm123?pid=TABAAAAAAAAAAAA1&affid=someone")).toEqual({
      asin: "TABAAAAAAAAAAAA1",
      url: "https://www.flipkart.com/redmi-pad-se/p/itm123?pid=TABAAAAAAAAAAAA1",
      label: "redmi pad se",
    });
    for (const u of ["https://www.amazon.in/s?k=tablets", "https://www.amazon.com/dp/B0CCCCCCC1", "https://evil.example/dp/B0CCCCCCC1", "nope"]) expect(storeLink(u)).toBeNull();
  });

  const ARTICLE = `<h1>Best tablets</h1><h2>1. Redmi Pad SE</h2><p>Text</p><a href="https://www.amazon.in/dp/B0CCCCCCC1?tag=blog-21">Buy on Amazon</a>
    <h2>2. Lenovo Tab M11</h2><a href="https://www.amazon.in/Lenovo-Cover/dp/B0CCCCCCC9">Lenovo Tab M11 cover</a><a href="https://amzn.to/abc">Lenovo Tab M11</a>
    <a href="https://www.amazon.in/dp/B0CCCCCCC2">₹12,999</a><h3>Honor Pad X9</h3><p>No link.</p>`;
  it("names a buy button by the heading above it and gives each model its own product", () => {
    const links = readStoreLinks(ARTICLE, "https://blog.example/best");
    expect(matchModels(["Redmi Pad SE", "Lenovo Tab M11", "Honor Pad X9"], links)).toEqual([
      { asin: "B0CCCCCCC1", title: "Redmi Pad SE", image: null },
      { asin: "B0CCCCCCC2", title: "Lenovo Tab M11", image: null },
    ]);
  });

  it("takes pictures from a copied store page for the exact model", () => {
    const page = `<img src="https://m.media-amazon.com/images/I/61cov._AC_UL320_.jpg" alt="Cover for Redmi Pad SE"><img src="https://m.media-amazon.com/images/I/71pad._AC_UL320_.jpg" alt="Redmi Pad SE | 8GB RAM">
      <img src="https://evil.example/images/I/1.jpg" alt="Lenovo Tab M11">`;
    expect(readPictures(page, [{ id: "a", model: "Redmi Pad SE" }, { id: "b", model: "Lenovo Tab M11" }])).toEqual([{ id: "a", url: "https://m.media-amazon.com/images/I/71pad.jpg" }]);
  });

  it("downloads public pages only", async () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1"]) expect(isPublicAddress(ip)).toBe(false);
    for (const ip of ["8.8.8.8", "2606:4700::1111"]) expect(isPublicAddress(ip)).toBe(true);
    const get = vi.fn(async () => new Response("<h1>x</h1>", { headers: { "content-type": "text/html" } }));
    expect(await fetchSourcePage("https://127.0.0.1/x", get as unknown as typeof fetch)).toBeNull();
    expect(await fetchSourcePage("http://8.8.8.8/x", get as unknown as typeof fetch)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect((await fetchSourcePage("https://8.8.8.8/x", get as unknown as typeof fetch))?.html).toBe("<h1>x</h1>");
    const redirect = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest" } }));
    expect(await fetchSourcePage("https://8.8.8.8/x", redirect as unknown as typeof fetch)).toBeNull();
    expect(redirect).toHaveBeenCalledTimes(1);
  });
});
