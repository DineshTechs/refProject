import "server-only";
import { isAmazonMarketplace } from "@/lib/affiliate/marketplace";
import { webResearchAvailable } from "@/lib/ai/web-research";
import { parseAmazonInput, resolveShortUrl } from "@/lib/amazon/url";
import { getMarketplace } from "@/lib/amazon/marketplaces";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { resolveFlipkartShortUrl } from "@/lib/flipkart/import";
import { FLIPKART_MARKETPLACE, inspectFlipkartUrl, isFlipkartHost } from "@/lib/flipkart/url";
import { resolveMyntraShortUrl } from "@/lib/myntra/import";
import { inspectMyntraUrl, isMyntraHost, MYNTRA_MARKETPLACE } from "@/lib/myntra/url";
import type { ImportItem } from "@/lib/import/types";
import { enqueueImport } from "@/lib/jobs/queue";
import { getSettings } from "@/lib/settings";
import { readProductText } from "@/lib/telegram/parse";

export const MAX_QUICK_ADD = 20;

/** The product a link leads to, following short links. Throws when it is not a product link. */
async function identify(input: string): Promise<{ asin: string; marketplace: string } | null> {
  if (isFlipkartHost(input)) {
    let info = inspectFlipkartUrl(input);
    if (!info.valid) throw new Error(info.error);
    if (info.isShortLink) info = inspectFlipkartUrl(await resolveFlipkartShortUrl(input));
    return info.pid ? { asin: info.pid, marketplace: FLIPKART_MARKETPLACE } : null;
  }
  if (isMyntraHost(input)) {
    let info = inspectMyntraUrl(input);
    if (!info.valid) throw new Error(info.error);
    if (info.isShortLink) info = inspectMyntraUrl(await resolveMyntraShortUrl(input));
    return info.id ? { asin: info.id, marketplace: MYNTRA_MARKETPLACE } : null;
  }
  let p = parseAmazonInput(input);
  if (p.kind === "short-url") p = parseAmazonInput((await resolveShortUrl(p.url)).toString());
  if (p.kind === "product-url") return { asin: p.asin, marketplace: p.marketplace.code };
  if (p.kind === "asin") return { asin: p.asin, marketplace: getMarketplace((await getSettings("amazon")).marketplace).code };
  return null;
}

/**
 * Adds every product linked in a piece of text (a pasted link, or what the
 * Amazon, Flipkart and Myntra apps share). Details, content and SEO are done by the
 * import, without an editor. Products already on the site are left as they are.
 */
export async function quickAdd(text: string, opts: { mode: "DRAFT" | "PUBLISH"; adminId: string }): Promise<ImportItem[]> {
  const { inputs, title } = readProductText(text);
  const research = await webResearchAvailable();
  const results: ImportItem[] = [];
  for (const input of inputs.slice(0, MAX_QUICK_ADD)) {
    let asin: string | null = null;
    try {
      const found = await identify(input);
      asin = found?.asin ?? null;
      if (found) {
        if (results.some((r) => r.asin === asin)) {
          results.push({ input, asin, result: "duplicate" });
          continue;
        }
        const productId =
          (await db.product.findUnique({ where: { asin_marketplace: found }, select: { id: true } }))?.id ??
          (!isAmazonMarketplace(found.marketplace)
            ? (await db.affiliateLink.findFirst({ where: { marketplace: found.marketplace, externalId: found.asin }, select: { productId: true } }))?.productId
            : undefined);
        if (productId) {
          results.push({ input, asin, result: "exists", productId });
          continue;
        }
      }
      const { job, duplicateOf } = await enqueueImport({ input, publishMode: opts.mode, adminId: opts.adminId, manual: { title, auto: { research } } });
      results.push({ input, asin: asin ?? job.asin, jobId: job.id, result: duplicateOf ? "already-importing" : "queued" });
    } catch (e) {
      results.push({ input, asin, result: "invalid", error: (e as Error).message });
    }
  }
  const queued = results.filter((r) => r.result === "queued").length;
  await audit({ adminId: opts.adminId, action: "import.quick", entityType: "ImportJob", details: { items: results.length, queued, mode: opts.mode } });
  return results;
}
