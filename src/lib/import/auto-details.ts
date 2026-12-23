import "server-only";
import type { Marketplace } from "@/lib/amazon/marketplaces";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { researchProduct, webResearchAvailable } from "@/lib/ai/web-research";
import type { ManualDetails } from "@/lib/import/pipeline";
import { factsFromTitle } from "@/lib/scraper/amazon-list";
import { fetchAmazonProductHtml, parseAmazonProductHtml, ScrapeBlockedError } from "@/lib/scraper/amazon-page";

/** Where a product's details came from: its Amazon page, web research, or only its listing title. */
export type DetailsSource = "amazon" | "web" | "title";

// Once Amazon blocks this server, asking again for every product only makes it worse.
const BLOCK_PAUSE_MS = 30 * 60_000;
let blockedUntil = 0;

/**
 * Fills in the details of a product found by the AI Bulk Scraper: its Amazon
 * page first, then (if allowed) web research, then what the title states.
 * Never throws: a product with few details is still saved for review.
 */
export async function autoFillDetails(asin: string, marketplace: Marketplace, manual: ManualDetails): Promise<{ manual: ManualDetails; note: string }> {
  const title = manual.title ?? "";
  const notes: string[] = [];
  let out: ManualDetails = { ...manual, features: factsFromTitle(title) };
  let source: DetailsSource = "title";
  let categoryText = title;

  if (Date.now() < blockedUntil) notes.push("Amazon is blocking this server, so its product page was not tried.");
  else {
    try {
      const p = parseAmazonProductHtml(await fetchAmazonProductHtml(marketplace.host, asin));
      if (p.asin && p.asin !== asin) notes.push(`Amazon showed another product (${p.asin}).`);
      else if (!p.title || (!p.features.length && !p.specs.length)) notes.push("The Amazon page had no readable details.");
      else {
        source = "amazon";
        categoryText = [p.title, ...p.breadcrumb, ...p.features.slice(0, 3)].join(" ");
        out = {
          ...manual,
          title: p.title,
          brand: p.brand ?? undefined,
          description: p.description ?? undefined,
          features: p.features.length ? p.features : out.features,
          specs: p.specs,
          images: p.images.length ? p.images : manual.images,
        };
        notes.push(`Read from the Amazon page: ${p.features.length} features, ${p.specs.length} specs, ${p.images.length} images.`);
      }
    } catch (e) {
      if (e instanceof ScrapeBlockedError) blockedUntil = Date.now() + BLOCK_PAUSE_MS;
      notes.push((e as Error).message);
    }
  }

  if (source === "title" && manual.auto?.research && title && (await webResearchAvailable())) {
    try {
      const facts = await researchProduct(title);
      if (facts) {
        source = "web";
        out = { ...out, brand: facts.brand ?? undefined, features: [...new Set([...(out.features ?? []), ...facts.features])].slice(0, 20), specs: facts.specs };
        notes.push(`Researched on the web (check before publishing): ${facts.sources.slice(0, 3).join(", ")}`);
      } else notes.push("Web research found no page about this exact product.");
    } catch (e) {
      notes.push(`Web research failed: ${(e as Error).message}`);
    }
  }
  if (source === "title") notes.push("Only the details in the listing title were used.");

  const categoryId = manual.categoryId ?? (await suggestCategoryId({ text: categoryText })) ?? undefined;
  return { manual: { ...out, categoryId, auto: { ...manual.auto, source } }, note: notes.join(" ") };
}
