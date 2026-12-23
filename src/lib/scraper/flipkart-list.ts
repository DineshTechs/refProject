/**
 * Finds products on a Flipkart search page. Like amazon-list.ts it is pure, so
 * the server uses it for pages it downloads and the browser for pages the admin
 * copies and pastes, and it reads no prices.
 *
 * Flipkart publishes no best-seller or trending charts. Its searches can be
 * sorted by popularity or newness, so its trends are those sorts applied to
 * well-known product types.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { flipkartPageUrl, inspectFlipkartUrl } from "@/lib/flipkart/url";
import type { ListItem, PriceRange } from "@/lib/scraper/amazon-list";
import { cleanText, flipkartImage, NOT_A_FACT } from "@/lib/scraper/flipkart-page";

export const FLIPKART_SORTS = [
  { key: "featured", label: "Flipkart's top results", param: null },
  { key: "best", label: "Most popular first", param: "popularity" },
  { key: "new", label: "Newest first", param: "recency_desc" },
] as const;
export type FlipkartSort = (typeof FLIPKART_SORTS)[number]["key"];

export const FLIPKART_TRENDS = [
  { key: "bestsellers", label: "Most popular", hint: "Flipkart's popularity order", param: "popularity" },
  { key: "new", label: "Newest", hint: "Latest arrivals", param: "recency_desc" },
] as const;
export type FlipkartTrend = (typeof FLIPKART_TRENDS)[number]["key"];

export const FLIPKART_DEPARTMENTS = [
  { key: "mobiles", label: "Mobile phones", keyword: "mobiles" },
  { key: "audio", label: "Headphones and earbuds", keyword: "bluetooth headphones" },
  { key: "watches", label: "Smart watches", keyword: "smart watches" },
  { key: "laptops", label: "Laptops", keyword: "laptops" },
  { key: "tv", label: "Televisions", keyword: "smart tv" },
  { key: "kitchen", label: "Kitchen appliances", keyword: "kitchen appliances" },
  { key: "home", label: "Home appliances", keyword: "home appliances" },
  { key: "beauty", label: "Beauty and grooming", keyword: "beauty products" },
  { key: "shoes", label: "Shoes", keyword: "shoes" },
  { key: "bags", label: "Bags and backpacks", keyword: "backpacks" },
  { key: "toys", label: "Toys", keyword: "toys" },
] as const;
export type FlipkartDepartment = (typeof FLIPKART_DEPARTMENTS)[number]["key"];

export type FlipkartListQuery =
  | { kind: "search"; keyword: string; sort: FlipkartSort; price?: PriceRange }
  | { kind: "trend"; trend: FlipkartTrend; department: FlipkartDepartment };

/** The words a query searches Flipkart for. */
export function flipkartKeyword(q: FlipkartListQuery): string {
  return q.kind === "search" ? q.keyword.trim() : FLIPKART_DEPARTMENTS.find((d) => d.key === q.department)!.keyword;
}

/** The Flipkart page that lists the products for a query. */
export function flipkartListUrl(q: FlipkartListQuery, page = 1): string {
  const params = new URLSearchParams({ q: flipkartKeyword(q) });
  const sort = q.kind === "search" ? FLIPKART_SORTS.find((s) => s.key === q.sort)?.param : FLIPKART_TRENDS.find((t) => t.key === q.trend)?.param;
  if (sort) params.set("sort", sort);
  if (q.kind === "search" && q.price) {
    params.append("p[]", `facets.price_range.from=${q.price.min}`);
    params.append("p[]", `facets.price_range.to=${q.price.max}`);
  }
  if (page > 1) params.set("page", String(page));
  return `https://www.flipkart.com/search?${params}`;
}

const NOT_A_TITLE = /^(ad|sponsored|add to compare|assured|new|trending|[\d.,() ]+|.*\.\.\.)$/i;
const isTitle = (s: string) => s.length >= 8 && /\p{L}{2}/u.test(s) && !NOT_A_TITLE.test(s) && !NOT_A_FACT.test(s);
const longest = (texts: string[]) => texts.filter(isTitle).sort((a, b) => b.length - a.length)[0] ?? "";
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Texts of the innermost elements. */
const leafTexts = (el: HTMLElement) =>
  [el, ...el.querySelectorAll("*")]
    .filter((e) => !e.childNodes.some((n) => n.nodeType === 1))
    .map((e) => cleanText(e.textContent))
    .filter(Boolean);

type Card = { url: string; slug: string; names: string[]; leaves: string[]; bullets: string[]; image: string | null };

/** Reads the products of a search page in page order, without labelled ads or repeats. */
export function parseFlipkartList(html: string): ListItem[] {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false } });
  const cards = new Map<string, Card>();
  for (const a of root.querySelectorAll("a")) {
    let href: string;
    try {
      href = new URL(cleanText(a.getAttribute("href")), "https://www.flipkart.com").toString();
    } catch {
      continue;
    }
    const pid = inspectFlipkartUrl(href).pid;
    const url = pid ? flipkartPageUrl(href) : null;
    if (!pid || !url || !/\/p\/itm/i.test(url)) continue;
    // A product has several links (image, name, price). Its card carries the product id.
    let box: HTMLElement = a;
    for (let p: HTMLElement | null = a.parentNode; p; p = p.parentNode) {
      if (p.getAttribute?.("data-id") === pid) {
        box = p;
        break;
      }
    }
    const card = cards.get(pid) ?? { url, slug: new URL(url).pathname.split("/")[1], names: [], leaves: [], bullets: [], image: null };
    const imgs = box.querySelectorAll("img");
    card.names.push(...[a, ...box.querySelectorAll("a")].map((x) => cleanText(x.getAttribute("title"))), ...imgs.map((i) => cleanText(i.getAttribute("alt"))));
    card.leaves.push(...leafTexts(box));
    card.bullets.push(...box.querySelectorAll("li").map((li) => cleanText(li.textContent)));
    card.image ??= imgs.map((i) => flipkartImage(i.getAttribute("src"))).find(Boolean) ?? null;
    cards.set(pid, card);
  }

  const items: ListItem[] = [];
  for (const [asin, c] of cards) {
    if (c.leaves.some((t) => /^(ad|sponsored)$/i.test(t))) continue;
    let title = longest(c.names) || longest(c.leaves.filter((t) => !c.bullets.includes(t)));
    if (!title) continue;
    // Fashion cards show the brand on its own line; the link's first words confirm which line that is.
    const brand = c.leaves.find((t) => t.length <= 40 && slugify(t).length > 1 && c.slug.startsWith(`${slugify(t)}-`));
    if (brand && !title.toLowerCase().includes(brand.toLowerCase())) title = `${brand} ${title}`;
    const features = [...new Set(c.bullets)].filter((b) => b.length > 3 && b.length <= 300 && !NOT_A_FACT.test(b)).slice(0, 10);
    items.push({ asin, title: title.slice(0, 250), image: c.image, url: c.url, ...(features.length ? { features } : {}) });
  }
  return items;
}
