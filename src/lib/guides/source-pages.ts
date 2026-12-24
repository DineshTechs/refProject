import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import type { SearchAnswer } from "@/lib/ai/web-research";
import { matchModels, readStoreLinks, storeLink, type StoreLink } from "@/lib/guides/web-products";
import type { Store } from "@/lib/scraper/stores";
import type { ListItem } from "@/lib/scraper/amazon-list";

/** Reads the articles a web search returned, to find the store links in them. */

const MAX_PAGES = 8;
const MAX_BYTES = 3_000_000;

const internal = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) internal.addSubnet(net, bits, "ipv4");

/** Only public IPv4 addresses and global IPv6 ones (2000::/3) may be contacted. */
export function isPublicAddress(ip: string): boolean {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1] ?? ip;
  return isIP(mapped) === 4 ? !internal.check(mapped, "ipv4") : isIP(mapped) === 6 && /^[23]/.test(mapped);
}

async function isPublicPage(url: URL): Promise<boolean> {
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  return addresses.length > 0 && addresses.every((a) => isPublicAddress(a.address));
}

async function readText(res: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size >= MAX_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Downloads one article. Null when it is not a public HTML page or cannot be read. */
export async function fetchSourcePage(raw: string, fetchImpl: typeof fetch = fetch): Promise<{ html: string; url: string } | null> {
  try {
    let url = new URL(raw);
    const signal = AbortSignal.timeout(12_000);
    for (let hop = 0; hop < 4; hop++) {
      if (!(await isPublicPage(url))) return null;
      const res = await fetchImpl(url, { redirect: "manual", signal, cache: "no-store", headers: { "user-agent": "Mozilla/5.0 (compatible; GuideResearch/1.0)", accept: "text/html" } });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (next) {
        await res.body?.cancel().catch(() => undefined);
        url = new URL(next, url);
        continue;
      }
      if (!res.ok || !/text\/html|xhtml/i.test(res.headers.get("content-type") ?? "")) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      return { html: await readText(res), url: url.toString() };
    }
  } catch {
    // An article that cannot be read is simply not used.
  }
  return null;
}

/** The product pages a web search should look for. Flipkart only when it is the only choice, as its pages rarely come up. */
export function productPages(stores: readonly Store[]): string {
  const pages = [
    ...(stores.includes("amazon") ? ["Amazon India product pages (amazon.in/dp)"] : []),
    ...(stores.includes("myntra") ? ["Myntra product pages (myntra.com links that end in a number and /buy)"] : []),
  ];
  return pages.join(" and ") || "Flipkart product pages (flipkart.com links with /p/itm)";
}

/** The recommended models that a store page or article in the search results links to a product. */
export async function findModelProducts(models: string[], answer: Pick<SearchAnswer, "sources" | "titles">): Promise<ListItem[]> {
  const direct: StoreLink[] = [];
  const articles: string[] = [];
  for (const url of answer.sources) {
    const link = storeLink(url, answer.titles[url]);
    if (link) direct.push(link);
    else if (!/(?:^|\.)(?:amazon\.[a-z.]+|flipkart\.com|myntra\.com|youtube\.com|google\.[a-z.]+)$/i.test(hostOf(url))) articles.push(url);
  }
  const pages = await Promise.all(articles.slice(0, MAX_PAGES).map((u) => fetchSourcePage(u)));
  return matchModels(models, [...direct, ...pages.flatMap((p) => (p ? readStoreLinks(p.html, p.url) : []))]);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
