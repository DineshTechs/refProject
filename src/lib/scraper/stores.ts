/** What the AI Bulk Scraper can ask each store for. Pure: used by the server and the browser. */
import { DEPARTMENTS, listPageUrl, parseAmazonList, SEARCH_SORTS, TRENDS, type ListItem, type ListQuery } from "@/lib/scraper/amazon-list";
import {
  FLIPKART_DEPARTMENTS,
  FLIPKART_SORTS,
  FLIPKART_TRENDS,
  flipkartListUrl,
  parseFlipkartList,
  type FlipkartListQuery,
} from "@/lib/scraper/flipkart-list";

export type Store = "amazon" | "flipkart";

export type StoreQuery = { store: "amazon"; query: ListQuery } | { store: "flipkart"; query: FlipkartListQuery };

type Option = { key: string; label: string };
type StoreInfo = {
  label: string;
  sorts: readonly Option[];
  trends: readonly (Option & { hint: string })[];
  departments: readonly Option[];
  parseList: (html: string) => ListItem[];
};

export const STORES: Record<Store, StoreInfo> = {
  amazon: { label: "Amazon", sorts: SEARCH_SORTS, trends: TRENDS, departments: DEPARTMENTS, parseList: parseAmazonList },
  flipkart: { label: "Flipkart", sorts: FLIPKART_SORTS, trends: FLIPKART_TRENDS, departments: FLIPKART_DEPARTMENTS, parseList: parseFlipkartList },
};

export function storeListUrl(q: StoreQuery, amazonHost: string, page = 1): string {
  return q.store === "amazon" ? listPageUrl(amazonHost, q.query, page) : flipkartListUrl(q.query, page);
}
