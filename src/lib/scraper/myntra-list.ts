/**
 * Finds products on a Myntra search page: from the data the page's own script
 * starts from (window.__myx), or from the product links when the page was
 * copied in a browser. Pure, like amazon-list.ts, so the server and the browser
 * both use it.
 *
 * Myntra has no best-seller charts, so its trends are its "popularity" and
 * "what's new" orders applied to well-known product types.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { inspectMyntraUrl, myntraNameFromUrl } from "@/lib/myntra/url";
import type { ListItem, PriceRange } from "@/lib/scraper/amazon-list";
import { cleanText, isObject, list, NOT_A_FACT, string, type Json } from "@/lib/scraper/flipkart-page";
import { myntraImage, readMyntraState } from "@/lib/scraper/myntra-page";

export const MYNTRA_SORTS = [
  { key: "featured", label: "Myntra's top results", param: null },
  { key: "best", label: "Most popular first", param: "popularity" },
  { key: "new", label: "Newest first", param: "new" },
] as const;
export type MyntraSort = (typeof MYNTRA_SORTS)[number]["key"];

export const MYNTRA_TRENDS = [
  { key: "bestsellers", label: "Most popular", hint: "Myntra's popularity order", param: "popularity" },
  { key: "new", label: "Newest", hint: "Myntra's latest arrivals", param: "new" },
] as const;
export type MyntraTrend = (typeof MYNTRA_TRENDS)[number]["key"];

export const MYNTRA_DEPARTMENTS = [
  { key: "men-tshirts", label: "Men's t-shirts", keyword: "men tshirts" },
  { key: "kurtas", label: "Women's kurtas and kurta sets", keyword: "women kurta sets" },
  { key: "dresses", label: "Dresses", keyword: "women dresses" },
  { key: "men-shirts", label: "Men's shirts", keyword: "men shirts" },
  { key: "sarees", label: "Sarees", keyword: "sarees" },
  { key: "jeans", label: "Jeans", keyword: "jeans" },
  { key: "jackets", label: "Jackets and sweatshirts", keyword: "jackets" },
  { key: "sports-shoes", label: "Sports shoes", keyword: "sports shoes" },
  { key: "casual-shoes", label: "Casual shoes", keyword: "casual shoes" },
  { key: "watches", label: "Watches", keyword: "watches" },
  { key: "bags", label: "Handbags and backpacks", keyword: "bags" },
  { key: "beauty", label: "Beauty and skin care", keyword: "skin care" },
  { key: "perfumes", label: "Perfumes", keyword: "perfumes" },
  { key: "jewellery", label: "Jewellery", keyword: "jewellery" },
  { key: "kids", label: "Kids' clothing", keyword: "kids clothing" },
  { key: "home", label: "Bedsheets and home furnishing", keyword: "bedsheets" },
] as const;
export type MyntraDepartment = (typeof MYNTRA_DEPARTMENTS)[number]["key"];

export type MyntraListQuery =
  | { kind: "search"; keyword: string; sort: MyntraSort; price?: PriceRange }
  | { kind: "trend"; trend: MyntraTrend; department: MyntraDepartment };

/** The Myntra page that lists the products for a query. It always shows the first 50: the address has no working page number. */
export function myntraListUrl(q: MyntraListQuery): string {
  const keyword = q.kind === "search" ? q.keyword.trim() : MYNTRA_DEPARTMENTS.find((d) => d.key === q.department)!.keyword;
  const params = new URLSearchParams({ rawQuery: keyword });
  const sort = q.kind === "search" ? MYNTRA_SORTS.find((s) => s.key === q.sort)?.param : MYNTRA_TRENDS.find((t) => t.key === q.trend)?.param;
  if (sort) params.set("sort", sort);
  if (q.kind === "search" && q.price) {
    const { min, max } = q.price;
    params.set("rf", `Price:${min}.0_${max}.0_${min}.0 TO ${max}.0`);
  }
  const slug = keyword.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return `https://www.myntra.com/${encodeURIComponent(slug || "search")}?${params}`;
}

const SELLS = new RegExp(
  String.raw`\b(?:${[
    "fashion|clothes|clothing|apparel|wear|\\w+wear|outfits?|dress(?:es)?|gowns?|skirts?|leggings?|jeggings?|jeans|trousers?|pants|joggers?|track ?(?:pants?|suits?)|shorts|cargos?",
    "t ?shirts?|tees?|tops|shirts?|polos?|hoodies?|sweat ?(?:shirts?|ers?)|sweaters?|cardigans?|jackets?|coats?|blazers?|suits?|waistcoats?|thermals?|raincoats?",
    "kurt(?:as?|is?)|sarees?|saris?|lehengas?|salwars?|dupattas?|sherwanis?|anarkalis?|palazzos?|ethnic|shawls?|stoles?|scarf|scarves|mufflers?|gloves",
    "bras?|briefs?|boxers?|lingerie|pyjamas?|pajamas?|nighties|socks|swim ?suits?",
    "shoes?|sneakers?|sandals?|slippers?|flip flops?|heels|boots?|loafers?|flats|footwear|juttis?|mojaris?",
    "bags?|backpacks?|handbags?|wallets?|clutch(?:es)?|purses?|totes?|duffels?|trolleys?|suitcases?|luggage",
    "watch(?:es)?|smart ?watch(?:es)?|belts?|sunglasses|caps|hats?|ties|jewell?ery|earrings?|necklaces?|bracelets?|bangles?|anklets?|mangalsutras?|rings?(?! light)",
    "beauty|make ?up|cosmetics?|lipsticks?|kajal|eyeliners?|mascaras?|foundations?|nail polish|skin ?care|sunscreens?|moisturi[sz]ers?|serums?|face ?(?:wash|creams?|masks?)|cleansers?|shampoos?|conditioners?|hair (?:oils?|care|dryers?|straighteners?)|perfumes?|deodorants?|fragrances?|body (?:lotions?|wash|mists?)|trimmers?|shavers?|grooming",
    "bed ?sheets?|bedding|blankets?|quilts?|comforters?|curtains?|cushions?|pillows?|towels?|carpets?|rugs?|doormats?|home (?:decor|furnishings?)|wall (?:decor|art)",
  ].join("|")})\b`,
  "i",
);

/** Whether Myntra has these products: fashion, beauty and home textiles. For anything else its search shows unrelated items. */
export const myntraSells = (words: string) => SELLS.test(words.replace(/['’]s\b/g, "").replace(/-/g, " "));

/** The products in the page's own data, in page order. Paid placements are left out. */
function stateProducts(html: string): Json[] {
  const search = readMyntraState(html)?.searchData;
  const results = isObject(search) ? search.results : null;
  return list(isObject(results) ? results.products : null).filter((p): p is Json => isObject(p) && p.isPLA !== true);
}

const linkOf = (raw: unknown) => {
  try {
    const { id, page } = inspectMyntraUrl(new URL(cleanText(String(raw ?? "")), "https://www.myntra.com/").toString());
    return id && page ? { id, page } : null;
  } catch {
    return null;
  }
};

/** Facts the list itself states. They matter because Myntra often refuses to show the server the product page. */
const factLines = (facts: [name: string, value: string][]) => {
  const features = facts.flatMap(([name, value]) => (value && value.length <= 80 ? [`${name}: ${value}`] : []));
  return features.length ? { features } : {};
};

/** The type of product in a link such as /casual-shoes/puma/puma-men-sneakers/123/buy. */
const typeOf = (page: string) => {
  const parts = new URL(page).pathname.split("/").filter(Boolean);
  return parts.length === 5 && /^[a-z0-9-]+$/i.test(parts[0]) ? parts[0].replace(/-/g, " ") : "";
};

function fromState(html: string): ListItem[] {
  return stateProducts(html).flatMap((p) => {
    const link = linkOf(p.landingPageUrl);
    if (!link) return [];
    const title = string(p.productName) || [p.brand, p.product].map(string).filter(Boolean).join(" ") || myntraNameFromUrl(link.page);
    if (!title) return [];
    const facts = factLines([
      ["Brand", string(p.brand)],
      ["Type", string(p.category) || typeOf(link.page)],
      ["Colour", string(p.primaryColour)],
      ["For", string(p.gender)],
    ]);
    return [{ asin: link.id, title: title.slice(0, 250), image: myntraImage(p.searchImage), url: link.page, ...facts }];
  });
}

const isName = (s: string) => s.length >= 8 && /\p{L}{2}/u.test(s) && !NOT_A_FACT.test(s);

/** A copied page keeps each product as one link with its picture, brand, name and price. */
function fromLinks(html: string): ListItem[] {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false } });
  const cards = new Map<string, { page: string; names: string[]; brand: string; image: string | null; ad: boolean }>();
  for (const a of root.querySelectorAll("a")) {
    const link = linkOf(a.getAttribute("href"));
    if (!link) continue;
    const box: HTMLElement = a.closest("li") ?? a;
    const imgs = a.querySelectorAll("img");
    const card = cards.get(link.id) ?? { page: link.page, names: [], brand: "", image: null, ad: false };
    card.names.push(
      ...imgs.flatMap((i) => [i.getAttribute("title"), i.getAttribute("alt")]).map(cleanText),
      cleanText(a.querySelectorAll("h3, h4").map((h) => h.textContent).join(" ")),
    );
    // The brand and the short name are separate headings.
    if (a.querySelector("h4")) card.brand ||= cleanText(a.querySelector("h3")?.textContent);
    card.image ??= imgs.map((i) => myntraImage(cleanText(i.getAttribute("src")))).find(Boolean) ?? null;
    card.ad ||= box.querySelectorAll("*").some((e) => /^(?:ad|sponsored)$/i.test(cleanText(e.textContent)));
    cards.set(link.id, card);
  }
  return [...cards].flatMap(([asin, c]) => {
    const title = c.names.find(isName) ?? myntraNameFromUrl(c.page);
    return title && !c.ad ? [{ asin, title: title.slice(0, 250), image: c.image, url: c.page, ...factLines([["Brand", c.brand], ["Type", typeOf(c.page)]]) }] : [];
  });
}

/** Reads the products of a search page in page order, without ads or repeats. */
export function parseMyntraList(html: string): ListItem[] {
  const seen = new Set<string>();
  const items = fromState(html);
  return (items.length ? items : fromLinks(html)).filter((i) => !seen.has(i.asin) && seen.add(i.asin));
}

/** Prices in the page's own data, for checking a budget only (see list-prices.ts). */
export function myntraStatePrices(html: string): [string, number][] {
  return stateProducts(html).flatMap((p) => {
    const id = linkOf(p.landingPageUrl)?.id;
    return id && typeof p.price === "number" && p.price > 0 ? [[id, p.price] as [string, number]] : [];
  });
}
