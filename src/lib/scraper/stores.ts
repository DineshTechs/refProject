/** What the AI Bulk Scraper can ask each store for. Pure: used by the server and the browser. */
import { DEPARTMENTS, listPageUrl, parseAmazonList, SEARCH_SORTS, TRENDS, type ListItem, type ListQuery } from "@/lib/scraper/amazon-list";
import { isMyntraHost } from "@/lib/myntra/url";
import {
  FLIPKART_DEPARTMENTS,
  FLIPKART_SORTS,
  FLIPKART_TRENDS,
  flipkartListUrl,
  parseFlipkartList,
  type FlipkartListQuery,
} from "@/lib/scraper/flipkart-list";
import {
  MYNTRA_DEPARTMENTS,
  MYNTRA_SORTS,
  MYNTRA_TRENDS,
  myntraListUrl,
  myntraSells,
  parseMyntraList,
  type MyntraListQuery,
} from "@/lib/scraper/myntra-list";

export const STORE_KEYS = ["amazon", "flipkart", "myntra"] as const;
export type Store = (typeof STORE_KEYS)[number];

export type StoreQuery = { store: "amazon"; query: ListQuery } | { store: "flipkart"; query: FlipkartListQuery } | { store: "myntra"; query: MyntraListQuery };

type Option = { key: string; label: string };
type StoreInfo = {
  label: string;
  sorts: readonly Option[];
  trends: readonly (Option & { hint: string })[];
  departments: readonly Option[];
  parseList: (html: string) => ListItem[];
  /** How many list pages can be read for one search. */
  pages: number;
};

export const STORES: Record<Store, StoreInfo> = {
  amazon: { label: "Amazon", sorts: SEARCH_SORTS, trends: TRENDS, departments: DEPARTMENTS, parseList: parseAmazonList, pages: 3 },
  flipkart: { label: "Flipkart", sorts: FLIPKART_SORTS, trends: FLIPKART_TRENDS, departments: FLIPKART_DEPARTMENTS, parseList: parseFlipkartList, pages: 3 },
  myntra: { label: "Myntra", sorts: MYNTRA_SORTS, trends: MYNTRA_TRENDS, departments: MYNTRA_DEPARTMENTS, parseList: parseMyntraList, pages: 1 },
};

export function storeListUrl(q: StoreQuery, amazonHost: string, page = 1): string {
  if (q.store === "myntra") return myntraListUrl(q.query);
  return q.store === "amazon" ? listPageUrl(amazonHost, q.query, page) : flipkartListUrl(q.query, page);
}

/** A store's search box, for a link the admin opens. */
export function storeSearchUrl(store: Store, words: string): string {
  return storeListUrl({ store, query: { kind: "search", keyword: words, sort: "featured" } }, "www.amazon.in");
}

/** The store a found product belongs to. Amazon products carry only their ASIN. */
export const itemStore = (i: { url?: string }): Store => (!i.url ? "amazon" : isMyntraHost(i.url) ? "myntra" : "flipkart");

/** The stores worth asking for these words. Myntra is asked for other things only when it is the only store chosen. */
export function storesFor(stores: readonly Store[], words: string): Store[] {
  const fit = stores.filter((s) => s !== "myntra" || myntraSells(words));
  return fit.length ? fit : [...stores];
}
