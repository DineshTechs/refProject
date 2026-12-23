/**
 * Checks a list page against a budget. Stores can ignore a price filter they do
 * not support, so the prices printed on the page are compared with the budget
 * and then thrown away: they are never saved or shown (see amazon-page.ts for
 * why). Pure: used by the server and, for pasted pages, by the browser.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { inspectFlipkartUrl } from "@/lib/flipkart/url";
import { decodeEntities, type ListItem } from "@/lib/scraper/amazon-list";

const DP_LINK = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?#"]|$)/i;
/** "₹14,999", also when more text follows ("₹14,999₹14,999M.R.P: ₹19,999"). */
const LEADING_PRICE = /^₹\s?(\d[\d,]*)/;
const ONLY_PRICE = /^₹\s?(\d[\d,]*)$/;
const amount = (s: string) => Number(s.replace(/,/g, ""));

function productId(href: string): string | null {
  const amazon = href.match(DP_LINK)?.[1];
  if (amazon) return amazon.toUpperCase();
  try {
    return inspectFlipkartUrl(new URL(href, "https://www.flipkart.com").toString()).pid;
  } catch {
    return null;
  }
}

/** Current price per product id, for the products whose price the page prints. */
export function listPrices(html: string): Map<string, number> {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false } });
  const prices = new Map<string, number>();
  for (const a of root.querySelectorAll("a")) {
    const id = productId(decodeEntities(a.getAttribute("href") ?? ""));
    if (!id || prices.has(id)) continue;
    const whole = decodeEntities(a.textContent).trim().match(LEADING_PRICE);
    // Flipkart puts the whole card in one link: the lowest stand-alone price is the selling price, not the MRP.
    const inside = [...a.querySelectorAll("*")]
      .filter((e: HTMLElement) => !e.childNodes.some((n) => n.nodeType === 1))
      .flatMap((e) => decodeEntities(e.textContent).trim().match(ONLY_PRICE)?.[1] ?? [])
      .map(amount);
    const price = whole ? amount(whole[1]) : inside.length ? Math.min(...inside) : null;
    if (price) prices.set(id, price);
  }
  return prices;
}

/** Leaves out the products the page prints a higher price for. */
export function withinBudget(items: ListItem[], html: string, max: number): ListItem[] {
  const prices = listPrices(html);
  return items.filter((i) => (prices.get(i.asin) ?? 0) <= max);
}
