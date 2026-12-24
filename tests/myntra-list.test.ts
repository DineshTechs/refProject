import { describe, expect, it } from "vitest";
import { matchModels, readPictures, readStoreLinks, storeLink } from "@/lib/guides/web-products";
import { withinBudget } from "@/lib/scraper/list-prices";
import { myntraListUrl, myntraSells, parseMyntraList } from "@/lib/scraper/myntra-list";
import { listItemSchema, storeImageSchema, storeQuerySchema } from "@/lib/scraper/query-schema";
import { itemStore, storeSearchUrl, storesFor } from "@/lib/scraper/stores";

const product = (id: number, name: string, price: number, more = {}) => ({
  productId: id,
  productName: name,
  brand: "Roadster",
  landingPageUrl: `tshirts/roadster/roadster-tee-${id}/${id}/buy`,
  searchImage: `http://assets.myntassets.com/assets/images/2025/${id}.jpg`,
  primaryColour: "Navy Blue",
  gender: "Men",
  price,
  mrp: price * 2,
  ...more,
});
const SOURCE = `<html><script>window.__myx = ${JSON.stringify({
  searchData: { results: { totalCount: 3, products: [product(11111111, "Roadster Men {Navy} T-shirt", 499), product(22222222, "Paid tee by a brand", 300, { isPLA: true }), product(33333333, "Roadster Men Black Polo T-shirt", 1200), product(11111111, "Roadster repeat", 499)] } },
})}</script></html>`;

const small = "https://assets.myntassets.com/f_webp,dpr_2,q_60,w_210,c_limit,fl_progressive/assets/images/2025/a.jpg";
const large = "https://assets.myntassets.com/h_1080,q_85,w_810/assets/images/2025/a.jpg";
const card = (id: number, img: string, price: string, extra = "") =>
  `<li><a href="https://www.myntra.com/tshirts/roadster/roadster-men-striped-t-shirt/${id}/buy">${img}<h3>Roadster</h3><h4>Men Striped T-shirt</h4><div><span><span>${price}</span><span>Rs. 1999</span></span><span>(50% OFF)</span></div></a>${extra}</li>`;
const COPIED = `<ul>${card(44444444, `<img src="${small}" title="Roadster Men Navy Striped T-shirt" alt="">`, "Rs. 499")}${card(55555555, "", "Rs. 1,299")}${card(66666666, "", "Rs. 99", "<div>AD</div>")}</ul><a href="https://www.myntra.com/tshirts">T-shirts</a>`;

describe("Myntra list pages", () => {
  it("reads the page's own data without ads, repeats or prices", () => {
    const items = parseMyntraList(SOURCE);
    expect(items.map((i) => i.asin)).toEqual(["11111111", "33333333"]);
    expect(items[0]).toEqual({
      asin: "11111111",
      title: "Roadster Men {Navy} T-shirt",
      image: "https://assets.myntassets.com/assets/images/2025/11111111.jpg",
      url: "https://www.myntra.com/tshirts/roadster/roadster-tee-11111111/11111111/buy",
      features: ["Brand: Roadster", "Type: tshirts", "Colour: Navy Blue", "For: Men"],
    });
  });
  it("reads a page copied in the browser, with large pictures", () => {
    const features = ["Brand: Roadster", "Type: tshirts"];
    expect(parseMyntraList(COPIED)).toEqual([
      { asin: "44444444", title: "Roadster Men Navy Striped T-shirt", image: large, url: "https://www.myntra.com/tshirts/roadster/roadster-men-striped-t-shirt/44444444/buy", features },
      { asin: "55555555", title: "Roadster Men Striped T-shirt", image: null, url: "https://www.myntra.com/tshirts/roadster/roadster-men-striped-t-shirt/55555555/buy", features },
    ]);
    expect(parseMyntraList("<p>nothing</p>")).toEqual([]);
  });
  it("keeps to a budget in both forms", () => {
    expect(withinBudget(parseMyntraList(SOURCE), SOURCE, 1000).map((i) => i.asin)).toEqual(["11111111"]);
    expect(withinBudget(parseMyntraList(COPIED), COPIED, 1000).map((i) => i.asin)).toEqual(["44444444"]);
  });
  it("only gives items the import accepts, as Myntra products", () => {
    for (const i of [...parseMyntraList(SOURCE), ...parseMyntraList(COPIED)]) {
      expect(listItemSchema.parse(i)).toEqual(i);
      expect(itemStore(i)).toBe("myntra");
    }
    expect(listItemSchema.safeParse({ asin: "44444444", title: "x", image: null, url: "https://www.myntra.com/a/b/c/55555555/buy" }).success).toBe(false);
    expect(listItemSchema.safeParse({ asin: "44444444", title: "x", image: null, url: "https://evil.example/a/b/c/44444444/buy" }).success).toBe(false);
    expect(storeImageSchema.safeParse(large).success).toBe(true);
  });
  it("builds search addresses and checks queries", () => {
    const u = new URL(myntraListUrl({ kind: "search", keyword: "Men's running shoes", sort: "best", price: { min: 400, max: 1000 } }));
    expect(u.pathname).toBe("/men-s-running-shoes");
    expect(Object.fromEntries(u.searchParams)).toEqual({ rawQuery: "Men's running shoes", sort: "popularity", rf: "Price:400.0_1000.0_400.0 TO 1000.0" });
    expect(myntraListUrl({ kind: "trend", trend: "new", department: "sarees" })).toBe("https://www.myntra.com/sarees?rawQuery=sarees&sort=new");
    expect(storeSearchUrl("myntra", "polo shirt")).toBe("https://www.myntra.com/polo-shirt?rawQuery=polo+shirt");
    expect(storeQuerySchema.safeParse({ store: "myntra", query: { kind: "trend", trend: "new", department: "mobiles" } }).success).toBe(false);
  });
});

describe("what Myntra sells", () => {
  it.each(["running shoes", "Men's T-shirts", "kurta sets", "sarees", "lipstick", "laptop bags", "smart watches", "bedsheets", "winter wear", "perfumes for men"])("%s", (w) => expect(myntraSells(w)).toBe(true));
  it.each(["room heater", "gaming phones", "tablets", "air fryers", "laptops", "ring light", "mixer grinder", "table lamp", "earbuds"])("not %s", (w) => expect(myntraSells(w)).toBe(false));
  it("is left out only when another store can be asked", () => {
    expect(storesFor(["amazon", "myntra"], "tablets")).toEqual(["amazon"]);
    expect(storesFor(["myntra"], "tablets")).toEqual(["myntra"]);
  });
});

describe("Myntra products in guides", () => {
  const url = "https://www.myntra.com/sports-shoes/puma/puma-men-softride-running-shoes/77777777/buy";
  it("come from links in search results and articles", () => {
    expect(storeLink(`${url}?utm_source=x`)).toEqual({ asin: "77777777", url, label: "Puma Men Softride Running Shoes" });
    const links = readStoreLinks(`<h2>Puma Softride Running Shoes</h2><a href="${url}">Buy on Myntra</a>`, "https://blog.example/");
    expect(matchModels(["Puma Softride"], links)).toEqual([{ asin: "77777777", title: "Puma Softride", image: null, url }]);
  });
  it("get their picture from a copied page", () => {
    expect(readPictures(`<img src="${small}" alt="" title="Puma Men Softride Running Shoes">`, [{ id: "p1", model: "Puma Softride" }])).toEqual([{ id: "p1", url: large }]);
  });
});
