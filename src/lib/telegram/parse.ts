import { isFlipkartHost } from "@/lib/flipkart/url";
import { isMyntraHost } from "@/lib/myntra/url";
import { marketplaceForHost, SHORT_LINK_HOSTS } from "@/lib/amazon/marketplaces";
import { STORES, type Store, type StoreQuery } from "@/lib/scraper/stores";

/** Pure helpers for what people type or tap in the bot. */

function isStoreLink(url: string): boolean {
  if (isFlipkartHost(url) || isMyntraHost(url)) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return SHORT_LINK_HOSTS.includes(host) || !!marketplaceForHost(host);
  } catch {
    return false;
  }
}

/**
 * The Amazon, Flipkart or Myntra products in a message: links, and ASINs on their own.
 * The store apps share a link together with the product's name; for a single
 * link that name is returned too, because it helps when the page can't be read.
 */
export function readProductText(text: string): { inputs: string[]; title?: string } {
  const inputs: string[] = [];
  const rest = text
    .replace(/https?:\/\/[^\s<>"]+/gi, (raw) => {
      const url = raw.replace(/[),.;!]+$/, "").replace(/^http:/i, "https:");
      if (isStoreLink(url)) inputs.push(url);
      return "\n";
    })
    .replace(/\bB0[A-Z0-9]{8}\b/g, (asin) => {
      inputs.push(asin);
      return "\n";
    });
  const unique = [...new Set(inputs)];
  if (unique.length !== 1) return { inputs: unique };
  const title = rest
    .split("\n")
    .map((l) =>
      l
        .replace(/^\W*(?:hi|hey)?[,!\s]*(?:(?:please )?(?:check|take a look|look)(?:\s+(?:this|it))?\s*(?:out|at)?(?:\s+this)?(?:\s+(?:product|item))?(?:\s+on (?:amazon|flipkart|myntra))?)\s*[:!-]*\s*/i, "")
        .replace(/\s*(?:on|at|from) (?:amazon|flipkart|myntra)[\s.!:]*$/i, "")
        .replace(/[\s:.,-]+$/, "")
        .trim(),
    )
    .sort((a, b) => b.length - a.length)[0];
  return { inputs: unique, title: title && title.length >= 8 ? title.slice(0, 250) : undefined };
}

/** Choices for "find products", carried in the buttons (Telegram allows 64 bytes). */
export type FindChoice = { kind: "q" | "t"; store: Store; count: number; publish: boolean; trend: number; dept: number };

export const FIND_COUNTS = [5, 10, 20, 30, 50];

export const encodeChoice = (c: FindChoice) =>
  [c.kind, c.store === "amazon" ? "a" : "f", c.count, c.publish ? "p" : "d", c.trend, c.dept].join(".");

export function decodeChoice(s: string): FindChoice | null {
  const m = s.match(/^([qt])\.([af])\.(\d{1,2})\.([pd])\.(\d{1,2})\.(\d{1,2})$/);
  if (!m) return null;
  const store: Store = m[2] === "a" ? "amazon" : "flipkart";
  const count = Number(m[3]);
  const within = (n: string, list: readonly unknown[]) => (Number(n) < list.length ? Number(n) : 0);
  return {
    kind: m[1] as "q" | "t",
    store,
    count: FIND_COUNTS.includes(count) ? count : 10,
    publish: m[4] === "p",
    trend: within(m[5], STORES[store].trends),
    dept: within(m[6], STORES[store].departments),
  };
}

/** The store search for a choice. Validate it with storeQuerySchema before use. */
export function choiceQuery(c: FindChoice, keyword: string): { store: Store; query: Record<string, string> } {
  const s = STORES[c.store];
  return {
    store: c.store,
    query:
      c.kind === "q"
        ? { kind: "search", keyword, sort: "best" }
        : { kind: "trend", trend: s.trends[c.trend].key, department: s.departments[c.dept].key },
  } satisfies { store: StoreQuery["store"]; query: Record<string, string> };
}
