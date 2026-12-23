/**
 * Finds products on an Amazon list page (search results, best sellers, movers
 * and shakers, new releases). Pure: used by the server for pages it downloads
 * and by the browser for pages the admin copies and pastes.
 *
 * Only what the page shows is read (ASIN, title, image). Prices are not read,
 * for the same reason as in amazon-page.ts.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { fullSizeImage } from "@/lib/scraper/amazon-page";

export type ListItem = {
  /** The store's product id: an ASIN, or a Flipkart pid. */
  asin: string;
  title: string;
  image: string | null;
  /** Flipkart only: the product link (a pid alone does not lead to the page). */
  url?: string;
  /** Flipkart only: the key specifications its list shows under a product. */
  features?: string[];
};

export const SEARCH_SORTS = [
  { key: "featured", label: "Amazon's top results", param: null },
  { key: "best", label: "Best sellers first", param: "exact-aware-popularity-rank" },
  { key: "rated", label: "Best rated first", param: "review-rank" },
  { key: "new", label: "Newest first", param: "date-desc-rank" },
] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number]["key"];

export const TRENDS = [
  { key: "trending", label: "Trending now", hint: "Biggest climbers in the last 24 hours", path: "movers-and-shakers" },
  { key: "bestsellers", label: "Best sellers", hint: "Most bought right now", path: "bestsellers" },
  { key: "new", label: "New and popular", hint: "Best-selling new launches", path: "new-releases" },
] as const;
export type Trend = (typeof TRENDS)[number]["key"];

/** Amazon India departments that have these charts ("" is all of Amazon). */
export const DEPARTMENTS = [
  { key: "", label: "All departments" },
  { key: "electronics", label: "Electronics" },
  { key: "computers", label: "Computers and accessories" },
  { key: "kitchen", label: "Home and kitchen" },
  { key: "beauty", label: "Beauty" },
  { key: "hpc", label: "Health and personal care" },
  { key: "apparel", label: "Clothing and accessories" },
  { key: "luggage", label: "Bags, wallets and luggage" },
  { key: "toys", label: "Toys and games" },
  { key: "office", label: "Office products" },
] as const;
export type Department = (typeof DEPARTMENTS)[number]["key"];

/** Whole rupees. The store itself applies it to its list. */
export type PriceRange = { min: number; max: number };

export type ListQuery =
  | { kind: "search"; keyword: string; sort: SearchSort; price?: PriceRange }
  | { kind: "trend"; trend: Trend; department: Department };

/** The Amazon page that lists the products for a query. */
export function listPageUrl(host: string, q: ListQuery, page = 1): string {
  if (q.kind === "search") {
    const params = new URLSearchParams({ k: q.keyword.trim() });
    const sort = SEARCH_SORTS.find((s) => s.key === q.sort)?.param;
    if (sort) params.set("s", sort);
    // Amazon counts this filter in paise.
    if (q.price) params.set("rh", `p_36:${q.price.min * 100}-${q.price.max * 100}`);
    if (page > 1) params.set("page", String(page));
    return `https://${host}/s?${params}`;
  }
  const path = TRENDS.find((t) => t.key === q.trend)!.path;
  return `https://${host}/gp/${path}${q.department ? `/${q.department}` : ""}${page > 1 ? `?pg=${page}` : ""}`;
}

const DP_LINK = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?#"]|$)/i;
const ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
export const decodeEntities = (s: string) =>
  s
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => codePoint(parseInt(h, 16), m))
    .replace(/&#(\d{1,7});/g, (m, d: string) => codePoint(Number(d), m))
    .replace(/&(amp|quot|apos|lt|gt|nbsp);/g, (_, n: string) => ENTITIES[n]);
const codePoint = (n: number, fallback: string) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback);
const clean = (s: string | null | undefined) =>
  decodeEntities(s ?? "")
    .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const NOT_A_TITLE = /^(sponsored|see more|see options|add to cart|image unavailable|product image|\d[\d,.]*\s*(ratings?)?|[₹$].*|.*out of 5 stars.*)$/i;
const isTitle = (s: string) => s.length >= 8 && /\p{L}{2}/u.test(s) && !NOT_A_TITLE.test(s);
const longest = (list: string[]) => list.filter(isTitle).sort((a, b) => b.length - a.length)[0] ?? "";

function imageOf(el: HTMLElement): string | null {
  for (const img of el.querySelectorAll("img")) {
    const src = decodeEntities(img.getAttribute("src") ?? "");
    if (/^https:\/\/[a-z0-9.-]*(media-amazon\.com|ssl-images-amazon\.com)\/images\/I\//i.test(src)) return fullSizeImage(src);
  }
  return null;
}

/** Paid placements are ads, not popular products. */
const isSponsored = (el: HTMLElement) =>
  !!el.querySelector(".puis-sponsored-label-text, .s-sponsored-label-text, [data-component-type='sp-sponsored-result']") ||
  el.classNames.includes("AdHolder") ||
  el.querySelectorAll("a").some((a) => /\/sspa\/click/i.test(a.getAttribute("href") ?? ""));

function readCard(el: HTMLElement, asin: string): ListItem | null {
  const titles = [
    ...el.querySelectorAll("h2").flatMap((h) => [h.getAttribute("aria-label"), h.textContent]),
    ...el.querySelectorAll("img").map((i) => i.getAttribute("alt")),
    ...el.querySelectorAll("a").filter((a) => DP_LINK.test(a.getAttribute("href") ?? "")).map((a) => a.textContent),
  ].map((t) => clean(t).replace(/^sponsored ad\s*[-–]\s*/i, ""));
  const title = longest(titles);
  return title ? { asin, title: title.slice(0, 250), image: imageOf(el) } : null;
}

/** Reads the products of a list page in page order, without ads or repeats. */
export function parseAmazonList(html: string): ListItem[] {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false } });
  const found = new Map<string, ListItem>();
  const ads = new Set<string>();
  const add = (item: ListItem | null) => {
    if (!item || ads.has(item.asin)) return;
    const old = found.get(item.asin);
    if (!old) found.set(item.asin, item);
    else found.set(item.asin, { asin: item.asin, title: longest([old.title, item.title]), image: old.image ?? item.image });
  };

  // 1. Search result cards.
  const cards = root.querySelectorAll('[data-component-type="s-search-result"]');
  for (const c of cards) {
    const asin = (c.getAttribute("data-asin") ?? "").toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(asin)) continue;
    if (isSponsored(c)) ads.add(asin);
    else add(readCard(c, asin));
  }
  if (found.size) return [...found.values()];

  // 2. Charts, and pages copied from the browser (which lose Amazon's markup):
  //    every link to a product, with the title and image inside it.
  for (const a of root.querySelectorAll("a")) {
    const href = decodeEntities(a.getAttribute("href") ?? "");
    if (/\/sspa\/click|\/product-reviews\/|#customerReviews/i.test(href)) continue;
    const asin = href.match(DP_LINK)?.[1]?.toUpperCase();
    if (!asin) continue;
    const title = longest([...a.querySelectorAll("img").map((i) => clean(i.getAttribute("alt"))), clean(a.textContent)]);
    const image = imageOf(a);
    if (title) add({ asin, title: title.slice(0, 250), image });
    else if (image) {
      const old = found.get(asin);
      if (old) add({ ...old, image: old.image ?? image });
    }
  }
  return [...found.values()];
}

/**
 * Facts that the listing title itself states. Indian listings pack the main
 * specifications into the title ("..., 40H Playtime, 13mm Drivers | IPX5"),
 * so its parts serve as features when the product page cannot be read.
 */
export function factsFromTitle(title: string): string[] {
  const parts = title
    .split(/\s*[|;]\s*|,(?!\d)\s*|\s*[()[\]]\s*|\s+[-–—]\s+|\s+with\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 3 && /\p{L}/u.test(p));
  return [...new Set(parts)].slice(0, 15);
}
