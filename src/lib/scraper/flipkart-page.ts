/**
 * Reads product details from a Flipkart product page's HTML. Flipkart renames
 * its CSS classes with every release, so nothing here depends on them: the
 * details come from the page's structured data (JSON-LD), from the data its own
 * scripts use, and from the shape of the specification rows.
 *
 * Prices are deliberately NOT read: Flipkart prices on the site come only from
 * the Flipkart Affiliate API.
 */
import { parse, type HTMLElement } from "node-html-parser";
import { FLIPKART_PID_RE, flipkartPageUrl } from "@/lib/flipkart/url";
import type { ScrapedProduct, ScrapedSpec } from "@/lib/scraper/amazon-page";
import { decodeEntities } from "@/lib/scraper/amazon-list";
import { fetchStoreHtml, ScrapeBlockedError } from "@/lib/scraper/fetch-page";

export const cleanText = (s: string | null | undefined) =>
  decodeEntities(s ?? "")
    .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Prices, offers, ratings and seller details: true today only, or not the product's own facts. */
export const NOT_A_FACT =
  /₹|\brs\.?\s*\d|\b(emi|cashback|bank offer|% off|discount|coupon|exchange offer|cash on delivery|free delivery|delivery by|\d[\d,]*\s*(ratings?|reviews?)|seller|bestseller|hot deal|only \d+ left|in the cart)\b/i;

/** Flipkart serves each image at any size named in its URL; this asks for a large one. */
export function flipkartImage(raw: string | null | undefined): string | null {
  const url = decodeEntities((raw ?? "").trim())
    .replace(/^(http:)?\/\//, "https://")
    .replace("{@width}", "832")
    .replace("{@height}", "832")
    .replace("{@quality}", "70");
  if (!/^https:\/\/[a-z0-9-]+\.flixcart\.com\/image\//i.test(url)) return null;
  return url.replace(/\/image\/\d+\/\d+\//, "/image/832/832/");
}

/** Same photo at another size or quality counts once. */
const imageKey = (url: string) => url.replace(/^https:\/\/[^/]+/, "").replace(/\?.*$/, "");

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
export const string = (v: unknown) => (typeof v === "string" ? cleanText(v.replace(/<[^>]*>/g, " ")) : "");

export function readJsonLd(root: HTMLElement): Json[] {
  const out: Json[] = [];
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      for (const node of list(JSON.parse(s.textContent))) {
        if (!isObject(node)) continue;
        out.push(node, ...list(node["@graph"]).filter(isObject));
      }
    } catch {
      /* ignore malformed blocks */
    }
  }
  return out;
}
export const isType = (node: Json, type: string) => list(node["@type"]).includes(type);

/** The data the page's own scripts start from. */
function readState(html: string): unknown {
  const at = html.indexOf("window.__INITIAL_STATE__");
  const start = at < 0 ? -1 : html.indexOf("{", at);
  const end = start < 0 ? -1 : html.indexOf("</script>", start);
  if (end < 0) return null;
  try {
    return JSON.parse(html.slice(start, end).trim().replace(/;$/, ""));
  } catch {
    return null;
  }
}

/** Calls `visit` for every object in the state. */
function walk(value: unknown, visit: (o: Json) => void) {
  const stack: unknown[] = [value];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    else if (isObject(v)) {
      visit(v);
      const children = Object.values(v);
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
}

const SKIP_SPECS = /price|mrp|offer|warranty service|customer care|country of origin address|generic name|importer|packer|manufacturer'?s? (name|details|address)/i;

export class SpecList {
  readonly specs: ScrapedSpec[] = [];
  add(rawName: string, rawValue: string) {
    const name = rawName.replace(/\s*:\s*$/, "");
    if (!name || !rawValue || name.length > 80 || rawValue.length > 400) return;
    if (SKIP_SPECS.test(name) || NOT_A_FACT.test(name) || /₹/.test(rawValue) || /^(n\/?a|na|-)$/i.test(rawValue)) return;
    if (this.specs.some((s) => s.name.toLowerCase() === name.toLowerCase())) return;
    this.specs.push({ name, value: rawValue });
  }
}

const childElements = (el: HTMLElement) => el.childNodes.filter((n): n is HTMLElement => n.nodeType === 1);
const HEADING = /^(specifications|product highlights|product details)$/i;

/** Specification rows in the visible page: table rows, and name/value pairs under a "Specifications" heading. */
function readSpecRows(root: HTMLElement, specs: SpecList) {
  for (const tr of root.querySelectorAll("tr")) {
    const cells = tr.querySelectorAll("td");
    if (cells.length === 2) specs.add(cleanText(cells[0].textContent), cleanText(cells[1].textContent));
  }
  if (specs.specs.length) return;
  for (const heading of root.querySelectorAll("div, h2, h3, span")) {
    if (childElements(heading).length || !HEADING.test(cleanText(heading.textContent))) continue;
    // Climb from the heading to the first block that holds several name/value pairs.
    let box: HTMLElement | null = heading.parentNode;
    for (let up = 0; box && up < 6; up++, box = box.parentNode) {
      const pairs = box.querySelectorAll("div, li").flatMap((el) => {
        const kids = childElements(el);
        if (kids.length !== 2 || kids.some((k) => k.querySelectorAll("*").length > 3)) return [];
        const [name, value] = kids.map((k) => cleanText(k.textContent));
        return /^\p{Lu}[\p{L}\d /&().-]{1,50}$/u.test(name) && value && !HEADING.test(name) ? [[name, value]] : [];
      });
      if (pairs.length >= 3) {
        for (const [name, value] of pairs) specs.add(name, value);
        break;
      }
    }
  }
}

/** True when the HTML is Flipkart's bot check or error page rather than a real page. */
export function isFlipkartBlockedPage(html: string): boolean {
  const title = html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? "";
  const pattern = /access denied|captcha|are you (a )?human|not a robot|unusual traffic|request blocked/i;
  return pattern.test(title) || (html.length < 30_000 && pattern.test(html));
}

/** True for a page source that came from Flipkart (rather than Amazon). */
export function isFlipkartHtml(html: string): boolean {
  return /flixcart\.com|www\.flipkart\.com/i.test(html) && !/id="productTitle"/.test(html);
}

const canonicalOf = (root: HTMLElement) =>
  decodeEntities(root.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? root.querySelector('meta[property="og:url"]')?.getAttribute("content") ?? "");

/** The address a Flipkart product page gives for itself, for page source pasted without a link. */
export function flipkartUrlOf(html: string): string | null {
  return flipkartPageUrl(canonicalOf(parse(html, { comment: false })));
}

/**
 * Parses a Flipkart product page. `pid` is the product the page should be about;
 * without it the first product id on the page is used. Throws
 * ScrapeBlockedError for bot-check pages.
 */
export function parseFlipkartProductHtml(html: string, pid?: string | null): ScrapedProduct {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: false, noscript: false } });
  const nodes = readJsonLd(root);
  const product = nodes.find((n) => isType(n, "Product"));
  const heading = cleanText(root.querySelector("h1")?.textContent);
  if (!product && isFlipkartBlockedPage(html)) throw new ScrapeBlockedError("Flipkart showed a bot check instead of the product page.");

  const meta = (name: string) => root.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content");
  const canonical = canonicalOf(root);
  const found =
    (pid && html.includes(pid) ? pid : null) ??
    canonical.match(/[?&]pid=([A-Z0-9]{16})\b/)?.[1] ??
    html.match(/"productId"\s*:\s*"([A-Z0-9]{16})"/)?.[1] ??
    html.match(/[?&]pid=([A-Z0-9]{16})\b/)?.[1] ??
    null;

  const specs = new SpecList();
  const images = new Map<string, string>();
  const addImage = (raw: unknown) => {
    const url = typeof raw === "string" ? flipkartImage(raw) : isObject(raw) ? flipkartImage(string(raw.url) || string(raw.contentUrl)) : null;
    if (url && !images.has(imageKey(url))) images.set(imageKey(url), url);
  };
  const features: string[] = [];
  const addFeature = (raw: unknown) => {
    const t = string(raw);
    if (t.length > 3 && !NOT_A_FACT.test(t) && !features.includes(t)) features.push(t.slice(0, 500));
  };

  walk(readState(html), (o) => {
    // Specification groups: { key: "General", attributes: [{ name: "Color", values: ["Black"] }] }
    for (const a of Array.isArray(o.attributes) ? o.attributes : []) {
      if (isObject(a) && Array.isArray(a.values)) specs.add(string(a.name), a.values.map(string).filter(Boolean).join(", "));
    }
    // The gallery. Suggested products keep their pictures elsewhere.
    for (const m of Array.isArray(o.multimediaComponents) ? o.multimediaComponents : []) {
      const v = isObject(m) && isObject(m.value) ? m.value : null;
      if (v?.contentType === "IMAGE") addImage(v.url);
    }
    // Bullet points: { highlights: { value: { text: ["40 hours"] } } } or a plain list. Only the first (the product's own).
    if (o.highlights && !features.length) {
      const h = isObject(o.highlights) && isObject(o.highlights.value) ? o.highlights.value.text : o.highlights;
      for (const x of Array.isArray(h) ? h : []) addFeature(x);
    }
  });
  if (!specs.specs.length) readSpecRows(root, specs);
  for (const i of list(product?.image)) addImage(i);
  addImage(meta("og:image") ?? "");

  const spec = (name: RegExp) => specs.specs.find((s) => name.test(s.name))?.value;
  const brand = string(isObject(product?.brand) ? product.brand.name : product?.brand) || spec(/^brand( name)?$/i) || "";
  const cut = /(\.\.\.|…)\s*(more)?$/i;
  let title = heading && !cut.test(heading) && !/^(flipkart|specifications)$/i.test(heading) ? heading : string(product?.name);
  if (!title) title = cleanText(meta("og:title")).split(/\s+(?:price in india|- buy)\b/i)[0].replace(/^buy\s+/i, "");
  title = title.replace(cut, "").trim();

  const crumbs = nodes.find((n) => isType(n, "BreadcrumbList"));
  const breadcrumb = list(crumbs?.itemListElement)
    .filter(isObject)
    .map((i) => string(i.name) || (isObject(i.item) ? string(i.item.name) : ""))
    .filter((n) => n && !/^home$/i.test(n) && n !== title);
  const description = string(product?.description);

  return {
    asin: found && FLIPKART_PID_RE.test(found) ? found : null,
    title: title ? title.slice(0, 250) : null,
    brand: brand.slice(0, 120) || null,
    features: features.slice(0, 20),
    description: description && !NOT_A_FACT.test(description) ? description.slice(0, 2000) : null,
    images: [...images.values()].slice(0, 10),
    specs: specs.specs.slice(0, 40),
    breadcrumb: breadcrumb.slice(0, 8),
  };
}

/** Downloads a Flipkart product or list page. Throws ScrapeBlockedError when Flipkart refuses or shows a bot check. */
export async function fetchFlipkartHtml(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const html = await fetchStoreHtml("Flipkart", url, fetchImpl);
  if (isFlipkartBlockedPage(html)) throw new ScrapeBlockedError("Flipkart showed a bot check instead of the page.");
  return html;
}
