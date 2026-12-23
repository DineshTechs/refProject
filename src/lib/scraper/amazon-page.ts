/**
 * Reads product details from an Amazon product page's HTML, without the
 * Amazon API. Ported from the idea of oxylabs/amazon-scraper, but in plain
 * Node: one HTTP request (no headless browser, so it fits shared hosting),
 * then the HTML is parsed here.
 *
 * Prices are deliberately NOT read: the Associates agreement only allows
 * showing Amazon prices that come from the official API.
 */
import { parse, type HTMLElement } from "node-html-parser";

export type ScrapedSpec = { name: string; value: string };

export type ScrapedProduct = {
  asin: string | null;
  title: string | null;
  brand: string | null;
  features: string[];
  description: string | null;
  images: string[];
  specs: ScrapedSpec[];
  /** Category path from the breadcrumb, e.g. ["Electronics", "Headphones"]. */
  breadcrumb: string[];
};

export class ScrapeBlockedError extends Error {
  constructor(message = "Amazon showed a CAPTCHA / robot check instead of the product page.") {
    super(message);
    this.name = "ScrapeBlockedError";
  }
}

const clean = (s: string | undefined | null) =>
  (s ?? "")
    .replace(/[‎‏‪-‮]/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

const text = (el: HTMLElement | null | undefined) => (el ? clean(decode(el.textContent)) : "");

/** True when the HTML is Amazon's robot check rather than a product page. */
export function isBlockedPage(html: string): boolean {
  return (
    /\/errors\/validateCaptcha/i.test(html) ||
    /Type the characters you see in this image/i.test(html) ||
    /Enter the characters you see below/i.test(html) ||
    (/api-services-support@amazon\.com/i.test(html) && !/id="productTitle"/.test(html))
  );
}

/** Amazon image URLs carry a size code like `._AC_SX300_.`; dropping it gives the full-size image. */
export function fullSizeImage(url: string): string {
  return url.replace(/\._[A-Z0-9_,]+_\.(jpg|jpeg|png|webp)$/i, ".$1");
}

function addImage(list: string[], url: string | undefined | null) {
  if (!url) return;
  const u = decode(url.trim());
  if (!/^https:\/\/[a-z0-9.-]*(media-amazon\.com|ssl-images-amazon\.com)\//i.test(u)) return;
  if (/\/(sprites|transparent-pixel|grey-pixel|loading)/i.test(u) || /\.gif$/i.test(u)) return;
  const full = fullSizeImage(u);
  if (!list.includes(full)) list.push(full);
}

function readImages(root: HTMLElement, html: string): string[] {
  const images: string[] = [];
  // 1. The gallery data in the page script: 'colorImages': { 'initial': [{"hiRes":"...","large":"..."}] }
  const block = html.match(/['"]colorImages['"]\s*:\s*\{\s*['"]initial['"]\s*:\s*(\[[\s\S]*?\])\s*\}/);
  if (block) {
    for (const m of block[1].matchAll(/"(?:hiRes|large)"\s*:\s*"(https:[^"]+)"/g)) addImage(images, m[1]);
  }
  // 2. The main image's data attributes.
  const landing = root.querySelector("#landingImage") ?? root.querySelector("#imgBlkFront") ?? root.querySelector("#main-image");
  if (landing) {
    addImage(images, landing.getAttribute("data-old-hires"));
    const dyn = landing.getAttribute("data-a-dynamic-image");
    if (dyn) {
      try {
        const sizes = JSON.parse(decode(dyn)) as Record<string, [number, number]>;
        const biggest = Object.entries(sizes).sort((a, b) => b[1][0] * b[1][1] - a[1][0] * a[1][1])[0];
        if (biggest) addImage(images, biggest[0]);
      } catch {
        /* ignore malformed attribute */
      }
    }
    addImage(images, landing.getAttribute("src"));
  }
  // 3. Thumbnails in the side strip.
  for (const img of root.querySelectorAll("#altImages img")) addImage(images, img.getAttribute("src"));
  // 4. Open Graph image as a last resort.
  addImage(images, root.querySelector('meta[property="og:image"]')?.getAttribute("content"));
  return images.slice(0, 10);
}

function readBrand(root: HTMLElement, specs: ScrapedSpec[]): string | null {
  const fromSpec = specs.find((s) => /^(brand|brand name|manufacturer)$/i.test(s.name))?.value;
  if (fromSpec) return fromSpec;
  const byline = text(root.querySelector("#bylineInfo"));
  if (!byline) return null;
  const m = byline.match(/^Visit the (.+?) Store$/i) ?? byline.match(/^Brand:\s*(.+)$/i);
  return clean(m ? m[1] : byline) || null;
}

const SKIP_SPECS = /^(customer reviews|best sellers rank|asin|date first available|item model number|is discontinued by product)$/i;

function readSpecs(root: HTMLElement): ScrapedSpec[] {
  const specs: ScrapedSpec[] = [];
  const push = (name: string, value: string) => {
    const n = clean(name).replace(/\s*:\s*$/, "");
    const v = clean(value);
    if (!n || !v || n.length > 80 || v.length > 400 || SKIP_SPECS.test(n)) return;
    if (specs.some((s) => s.name.toLowerCase() === n.toLowerCase())) return;
    specs.push({ name: n, value: v });
  };
  // Overview table above the bullets.
  for (const tr of root.querySelectorAll("#productOverview_feature_div tr")) {
    const tds = tr.querySelectorAll("td");
    if (tds.length >= 2) push(text(tds[0]), text(tds[1]));
  }
  // Technical details / additional information tables.
  for (const tr of root.querySelectorAll(
    "#productDetails_techSpec_section_1 tr, #productDetails_techSpec_section_2 tr, #productDetails_detailBullets_sections1 tr, #technicalSpecifications_section_1 tr",
  )) {
    push(text(tr.querySelector("th")), text(tr.querySelector("td")));
  }
  // "Product details" bullet list layout.
  for (const li of root.querySelectorAll("#detailBullets_feature_div li")) {
    const spans = li.querySelectorAll("span.a-list-item > span");
    if (spans.length >= 2) push(text(spans[0]), text(spans[1]));
  }
  return specs.slice(0, 40);
}

function readFeatures(root: HTMLElement): string[] {
  const out: string[] = [];
  for (const li of root.querySelectorAll("#feature-bullets li, #featurebullets_feature_div li")) {
    if (li.classNames.includes("aok-hidden") || li.id === "replacementPartsFitmentBullet") continue;
    const t = text(li.querySelector("span.a-list-item") ?? li);
    if (t && t.length > 3 && !/^(see more product details|›)/i.test(t) && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 20).map((f) => f.slice(0, 500));
}

function readDescription(root: HTMLElement): string | null {
  const d = text(root.querySelector("#productDescription")) || text(root.querySelector("#bookDescription_feature_div"));
  if (d) return d.slice(0, 2000);
  const meta = root.querySelector('meta[name="description"]')?.getAttribute("content");
  return meta ? clean(decode(meta)).slice(0, 2000) : null;
}

function readAsin(root: HTMLElement, html: string): string | null {
  const v =
    root.querySelector("input#ASIN")?.getAttribute("value") ??
    root.querySelector('input[name="ASIN"]')?.getAttribute("value") ??
    root.querySelector("[data-asin]")?.getAttribute("data-asin") ??
    html.match(/"(?:parentAsin|currentAsin|mediaAsin)"\s*:\s*"([A-Z0-9]{10})"/)?.[1] ??
    html.match(/<link rel="canonical" href="[^"]*\/dp\/([A-Z0-9]{10})/i)?.[1];
  return v && /^[A-Z0-9]{10}$/i.test(v) ? v.toUpperCase() : null;
}

/** Parses an Amazon product page. Throws ScrapeBlockedError for robot-check pages. */
export function parseAmazonProductHtml(html: string): ScrapedProduct {
  if (isBlockedPage(html)) throw new ScrapeBlockedError();
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: false, noscript: false } });
  const specs = readSpecs(root);
  const title = text(root.querySelector("#productTitle")) || text(root.querySelector("#title")) || null;
  const breadcrumb = root
    .querySelectorAll("#wayfinding-breadcrumbs_feature_div li a")
    .map((a) => text(a))
    .filter(Boolean);
  return {
    asin: readAsin(root, html),
    title: title ? title.slice(0, 250) : null,
    brand: readBrand(root, specs)?.slice(0, 120) ?? null,
    features: readFeatures(root),
    description: readDescription(root),
    images: readImages(root, html),
    specs,
    breadcrumb,
  };
}

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-IN,en;q=0.9",
  "Cache-Control": "no-cache",
  "Upgrade-Insecure-Requests": "1",
};

async function fetchAmazonHtml(url: string, fetchImpl: typeof fetch): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: BROWSER_HEADERS, redirect: "follow", signal: AbortSignal.timeout(15_000), cache: "no-store" });
  } catch (e) {
    throw new Error(`Could not reach Amazon: ${(e as Error).message}`);
  }
  if (res.status === 404) throw new Error("Amazon says this page does not exist (404).");
  if (res.status === 503 || res.status === 429 || res.status === 403) {
    throw new ScrapeBlockedError(`Amazon refused the request (HTTP ${res.status}). It is blocking automated requests from this server.`);
  }
  if (!res.ok) throw new Error(`Amazon returned HTTP ${res.status}.`);
  return res.text();
}

/**
 * Downloads https://{host}/dp/{asin} with browser-like headers (one request,
 * 15 s timeout). Throws ScrapeBlockedError when Amazon refuses or shows a CAPTCHA.
 */
export async function fetchAmazonProductHtml(host: string, asin: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const html = await fetchAmazonHtml(`https://${host}/dp/${encodeURIComponent(asin)}`, fetchImpl);
  if (isBlockedPage(html)) throw new ScrapeBlockedError();
  return html;
}

/** Downloads a list page (search results or a chart; see amazon-list.ts). Same rules as above. */
export async function fetchAmazonListHtml(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const html = await fetchAmazonHtml(url, fetchImpl);
  if (/\/errors\/validateCaptcha|Type the characters you see in this image|Enter the characters you see below/i.test(html)) {
    throw new ScrapeBlockedError("Amazon showed a robot check instead of the product list.");
  }
  return html;
}
