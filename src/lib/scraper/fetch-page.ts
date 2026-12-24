/** Downloads one store page the way a browser would. Shared by the Amazon, Flipkart and Myntra scrapers. */

export class ScrapeBlockedError extends Error {
  constructor(message = "Amazon showed a CAPTCHA / robot check instead of the product page.") {
    super(message);
    this.name = "ScrapeBlockedError";
  }
}

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-IN,en;q=0.9",
  "Cache-Control": "no-cache",
  "Upgrade-Insecure-Requests": "1",
};

/** One request, 15 s timeout. Throws ScrapeBlockedError when the store refuses it. */
export async function fetchStoreHtml(store: "Amazon" | "Flipkart" | "Myntra", url: string, fetchImpl: typeof fetch): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: BROWSER_HEADERS, redirect: "follow", signal: AbortSignal.timeout(15_000), cache: "no-store" });
  } catch (e) {
    if (e instanceof ScrapeBlockedError) throw e;
    throw new Error(`Could not reach ${store}: ${(e as Error).message}`);
  }
  if (res.status === 404) throw new Error(`${store} says this page does not exist (404).`);
  // 529 is Flipkart's own "too busy" answer to automated visitors.
  if ([403, 429, 503, 529].includes(res.status)) {
    throw new ScrapeBlockedError(`${store} refused the request (HTTP ${res.status}). It is blocking automated requests from this server.`);
  }
  if (!res.ok) throw new Error(`${store} returned HTTP ${res.status}.`);
  return res.text();
}
