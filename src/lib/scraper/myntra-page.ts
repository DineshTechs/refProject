/**
 * Reads product details from a Myntra product page's HTML: from the data the
 * page's own script starts from (window.__myx), with the page's structured
 * data (JSON-LD) as a fallback.
 *
 * Prices are deliberately NOT read: Myntra has no price API, and a copied
 * price would soon be wrong.
 */
import { parse } from "node-html-parser";
import { inspectMyntraUrl } from "@/lib/myntra/url";
import type { ScrapedProduct } from "@/lib/scraper/amazon-page";
import { fetchStoreHtml, ScrapeBlockedError } from "@/lib/scraper/fetch-page";
import { cleanText, isObject, isType, list, NOT_A_FACT, readJsonLd, SpecList, string, type Json } from "@/lib/scraper/flipkart-page";

/** Myntra serves each image at any size named in its URL; this asks for a large one. */
export function myntraImage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const url = raw
    .trim()
    .replace(/^(http:)?\/\//, "https://")
    .replace("($height)", "1080")
    .replace("($width)", "810")
    .replace("($qualityPercentage)", "85")
    // List pages show small versions: "/f_webp,dpr_2,q_60,w_210,.../assets/images/x.jpg".
    .replace(/(\.myntassets\.com\/)[a-z]+_[^/]*\/(?=(?:v1\/)?assets\/)/i, "$1h_1080,q_85,w_810/");
  return /^https:\/\/[a-z0-9-]+\.myntassets\.com\//i.test(url) && !url.includes("($") ? url : null;
}

/** Same photo at another size counts once. */
const imageKey = (url: string) => url.replace(/^https:\/\/[^/]+/, "").replace(/^.*?\/(?=(v1\/)?assets\/)/, "/").replace("/v1/", "/");

/** The JSON object that starts at `start`, up to its closing brace. */
function readObject(text: string, start: number): unknown {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The data a Myntra page's own script starts from. */
export function readMyntraState(html: string): Json | null {
  const at = html.search(/window\.__myx\s*=\s*\{/);
  const state = at < 0 ? null : readObject(html, html.indexOf("{", at));
  return isObject(state) ? state : null;
}

function readPdpData(html: string): Json | null {
  const pdp = readMyntraState(html)?.pdpData;
  return isObject(pdp) ? pdp : null;
}

/** True when the HTML is Myntra's bot check or maintenance page rather than a real page. */
export function isMyntraBlockedPage(html: string): boolean {
  const title = html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? "";
  return /access denied|captcha|site maintenance|request blocked|robot/i.test(title) || (html.length < 30_000 && /oops! something went wrong|access denied|captcha/i.test(html));
}

/** True for a page source that came from Myntra. */
export function isMyntraHtml(html: string): boolean {
  return /myntassets\.com/i.test(html) && /window\.__myx|www\.myntra\.com/i.test(html) && !/id="productTitle"/.test(html);
}

/** Parses a Myntra product page. Throws ScrapeBlockedError for bot-check pages. */
export function parseMyntraProductHtml(html: string): ScrapedProduct & { page: string | null } {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: false, noscript: false } });
  const pdp = readPdpData(html);
  const nodes = readJsonLd(root);
  const ld = nodes.find((n) => isType(n, "Product"));
  if (!pdp && !ld && isMyntraBlockedPage(html)) throw new ScrapeBlockedError("Myntra showed a bot check instead of the product page.");

  const canonical = root.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? root.querySelector('meta[property="og:url"]')?.getAttribute("content") ?? "";
  const link = inspectMyntraUrl(canonical);
  const id = (typeof pdp?.id === "number" || typeof pdp?.id === "string" ? String(pdp.id) : null) ?? link.id;

  const images = new Map<string, string>();
  const addImage = (raw: unknown) => {
    const url = myntraImage(raw);
    if (url && !images.has(imageKey(url))) images.set(imageKey(url), url);
  };
  const albums = list(isObject(pdp?.media) ? pdp.media.albums : null).filter(isObject);
  const album = albums.find((a) => a.name === "default") ?? albums[0];
  for (const i of list(album?.images).filter(isObject)) addImage(i.secureSrc ?? i.src ?? i.imageURL);
  if (!images.size) for (const i of list(ld?.image)) addImage(isObject(i) ? (i.url ?? i.contentUrl) : i);

  const specs = new SpecList();
  if (isObject(pdp?.articleAttributes)) for (const [name, value] of Object.entries(pdp.articleAttributes)) specs.add(cleanText(name), string(value));
  const colour = string(pdp?.baseColour);
  if (colour) specs.add("Colour", colour);

  // Descriptions are small pieces of HTML: list items and line breaks separate the facts.
  const features: string[] = [];
  let description = "";
  for (const d of list(pdp?.productDetails).filter(isObject)) {
    if (/size|delivery|return/i.test(string(d.title))) continue;
    const lines = String(d.description ?? "")
      .split(/<\/?(?:li|br|p|ul|ol|div)\b[^>]*>/i)
      .map(string)
      .filter((l) => l.length > 3 && !NOT_A_FACT.test(l));
    if (/product details/i.test(string(d.title)) && !description) description = lines.join(". ").replace(/\.\. /g, ". ");
    for (const l of lines) if (!features.includes(l)) features.push(l.slice(0, 500));
  }
  if (!description) {
    const t = string(ld?.description);
    if (t && !NOT_A_FACT.test(t)) description = t;
  }

  const analytics = isObject(pdp?.analytics) ? pdp.analytics : {};
  const crumbs = nodes.find((n) => isType(n, "BreadcrumbList"));
  const breadcrumb = pdp
    ? [analytics.masterCategory, analytics.subCategory, analytics.articleType].map(string)
    : list(crumbs?.itemListElement)
        .filter(isObject)
        .map((i) => string(i.name) || (isObject(i.item) ? string(i.item.name) : ""));
  const title = string(pdp?.name) || string(ld?.name);
  const brand = string(isObject(pdp?.brand) ? pdp.brand.name : pdp?.brand) || string(isObject(ld?.brand) ? ld.brand.name : ld?.brand);

  return {
    asin: id && /^\d{4,12}$/.test(id) ? id : null,
    title: title ? title.slice(0, 250) : null,
    brand: brand.slice(0, 120) || null,
    features: features.slice(0, 20),
    description: description.slice(0, 2000) || null,
    images: [...images.values()].slice(0, 10),
    specs: specs.specs.slice(0, 40),
    breadcrumb: breadcrumb.filter((n, i, a) => n && !/^home$/i.test(n) && a.indexOf(n) === i).slice(0, 8),
    page: link.page,
  };
}

/** Downloads a Myntra product or search page. Throws ScrapeBlockedError when Myntra refuses or shows a bot check. */
export async function fetchMyntraHtml(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  // Myntra turns automated visitors away by dropping the connection, not with an error page.
  const dropped = () => Promise.reject(new ScrapeBlockedError("Myntra did not answer this server. It often turns automated visitors away."));
  const html = await fetchStoreHtml("Myntra", url, (...args) => fetchImpl(...args).catch(dropped));
  if (isMyntraBlockedPage(html) && !readMyntraState(html)) throw new ScrapeBlockedError("Myntra showed a bot check instead of the page.");
  return html;
}
