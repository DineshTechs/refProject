/**
 * Finds the store product (ASIN, Flipkart pid or Myntra number) of a recommended model in what
 * a web search returned: store pages among the results, and store links inside
 * the articles. An id counts only when it stands in a real link whose own words
 * name exactly that model; ids stated by the AI are never used. Pure.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { extractAsinFromUrl } from "@/lib/amazon/url";
import { flipkartPageUrl, inspectFlipkartUrl } from "@/lib/flipkart/url";
import { inspectMyntraUrl, myntraNameFromUrl } from "@/lib/myntra/url";
import { decodeEntities, type ListItem } from "@/lib/scraper/amazon-list";
import { fullSizeImage } from "@/lib/scraper/amazon-page";
import { flipkartImage } from "@/lib/scraper/flipkart-page";
import { myntraImage } from "@/lib/scraper/myntra-page";

export type StoreLink = { asin: string; url?: string; label: string };

/** Words that tell one model from its sibling: "Note 14" is not "Note 14 Pro". */
const VARIANTS = new Set(["pro", "plus", "max", "ultra", "lite", "neo", "fe", "se", "mini", "turbo", "prime", "power", "air", "edge", "go", "play", "ace", "x", "s", "r", "e", "t", "i"]);
/** Words that listings add or leave out for the same model. */
const FILLER = new Set(
  "the a an and with for in of new latest best 5g 4g lte wifi wi fi mobile phone smartphone tablet tab laptop gaming india edition series inch gb tb ram rom ssd black blue white green grey gray silver".split(" "),
);
/** Accessories name the phone they fit. */
const ACCESSORY = /\b(?:case|cover|covers|cases|screen ?guard|protector|tempered|glass|charger|cable|adapter|skin|stand|holder|sleeve|strap|pouch|compatible|replacement|refurbished|renewed)\b/i;

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
const isSize = (w: string) => /^\d+(?:gb|tb|mah|hz|mp|w|cm)$/.test(w);

/** Whether `label` (a link's words or a listing title) names exactly this model. */
export function namesModel(model: string, label: string): boolean {
  const core = words(model).filter((w) => !FILLER.has(w) && !isSize(w));
  const has = words(label);
  // "Redmi" alone, or a model without any number or second word, is too vague to match on.
  if (core.length < 2) return false;
  const joined = has.join("");
  const present = new Set(has);
  if (!core.every((w) => present.has(w) || (/\d/.test(w) && w.length >= 3 && joined.includes(w)))) return false;
  if (ACCESSORY.test(label) && !ACCESSORY.test(model)) return false;
  // Look only next to the model's own words: "Pro" elsewhere in a long title may describe something else.
  const last = Math.max(...core.map((w) => has.lastIndexOf(w)));
  const next = has.slice(last + 1, last + 3).find((w) => !FILLER.has(w));
  return !next || !VARIANTS.has(next) || core.includes(next);
}

/** The product a store URL leads to, or null. Its label starts with the words in the URL. */
export function storeLink(raw: string, label = ""): StoreLink | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const slug = (part: string | undefined) => {
    try {
      return decodeURIComponent(part ?? "").replace(/-/g, " ");
    } catch {
      return "";
    }
  };
  if (/^(?:www\.|m\.)?amazon\.in$/i.test(url.hostname)) {
    const asin = extractAsinFromUrl(url);
    const first = url.pathname.split("/")[1];
    return asin ? { asin, label: label.trim() || (/^(?:dp|gp|exec|o|product-reviews)$/i.test(first) ? "" : slug(first)) } : null;
  }
  const myntra = inspectMyntraUrl(raw);
  if (myntra.id && myntra.page) return { asin: myntra.id, url: myntra.page, label: label.trim() || (myntraNameFromUrl(myntra.page) ?? "") };
  const { pid } = inspectFlipkartUrl(raw);
  const page = pid ? flipkartPageUrl(raw) : null;
  return pid && page ? { asin: pid, url: page, label: label.trim() || slug(url.pathname.split("/")[1]) } : null;
}

/** Pictures for products from a copied store page (search results or a product page): the first store image described as that model. */
export function readPictures(html: string, products: { id: string; model: string }[]): { id: string; url: string }[] {
  const images = parse(html, { comment: false })
    .querySelectorAll("img")
    .flatMap((img) => {
      const src = decodeEntities(img.getAttribute("src") ?? "");
      const url = /^https:\/\/[a-z0-9.-]*(?:media-amazon|ssl-images-amazon)\.com\/images\/I\//i.test(src) ? fullSizeImage(src) : (flipkartImage(src) ?? myntraImage(src));
      // Myntra names its pictures in the title.
      const alt = decodeEntities(img.getAttribute("alt") || img.getAttribute("title") || "");
      return url && alt ? [{ url, alt }] : [];
    });
  return products.flatMap(({ id, model }) => {
    const hit = images.find((i) => namesModel(model, i.alt));
    return hit ? [{ id, url: hit.url }] : [];
  });
}

const NAMELESS = /^(?:[₹\d,.\s]*|(?:buy|check|view|see|get|shop|order|visit)\b.*|amazon(?:\.in)?|flipkart|myntra|.*\b(?:on|at|from) (?:amazon|flipkart|myntra)\b.*|here|link|click here|price)$/i;
const text = (e: HTMLElement) => decodeEntities(e.textContent).replace(/\s+/g, " ").trim();

/** Store links in an article, each named by its own text or, for "Buy on Amazon" buttons, the heading above it. */
export function readStoreLinks(html: string, baseUrl: string): StoreLink[] {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false } });
  const out: StoreLink[] = [];
  let heading = "";
  for (const el of root.querySelectorAll("h1, h2, h3, h4, a")) {
    if (el.tagName !== "A") {
      heading = text(el);
      continue;
    }
    let href: string;
    try {
      href = new URL(decodeEntities(el.getAttribute("href") ?? ""), baseUrl).toString();
    } catch {
      continue;
    }
    const own = text(el);
    const link = storeLink(href, NAMELESS.test(own) ? heading : own);
    if (link?.label) out.push(link);
  }
  return out;
}

/** The first link that names each model. A model whose links disagree within one page keeps the first, as the article does. */
export function matchModels(models: string[], links: StoreLink[]): ListItem[] {
  const used = new Set<string>();
  const items: ListItem[] = [];
  for (const model of models) {
    const hit = links.find((l) => !used.has(l.asin) && namesModel(model, l.label));
    if (!hit) continue;
    used.add(hit.asin);
    items.push({ asin: hit.asin, title: model, image: null, ...(hit.url ? { url: hit.url } : {}) });
  }
  return items;
}
