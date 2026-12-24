import "server-only";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { researchProduct, webResearchAvailable } from "@/lib/ai/web-research";
import type { ManualDetails } from "@/lib/import/pipeline";
import { factsFromTitle } from "@/lib/scraper/amazon-list";
import type { ScrapedProduct } from "@/lib/scraper/amazon-page";
import { ScrapeBlockedError } from "@/lib/scraper/fetch-page";

/** Where a product's details came from: its store page (or the store's API), web research, or only its listing. */
export type DetailsSource = "amazon" | "flipkart" | "myntra" | "web" | "title";

type StoreName = "Amazon" | "Flipkart" | "Myntra";
const SOURCE_OF = { Amazon: "amazon", Flipkart: "flipkart", Myntra: "myntra" } as const;

type StorePage = {
  store: StoreName;
  /** ASIN, Flipkart pid or Myntra product id. */
  id: string;
  /** Downloads and reads the product page. */
  read: () => Promise<ScrapedProduct>;
};

// Once a store blocks this server, asking again for every product only makes it worse.
const BLOCK_PAUSE_MS = 30 * 60_000;
const blockedUntil = { Amazon: 0, Flipkart: 0, Myntra: 0 };

/**
 * Fills in the details of a product found by the AI Bulk Scraper: its store
 * page first, then (if allowed) web research, then what the listing states.
 * Never throws: a product with few details is still saved for review.
 */
export async function autoFillDetails({ store, id, read }: StorePage, manual: ManualDetails): Promise<{ manual: ManualDetails; note: string }> {
  const title = manual.title ?? "";
  const notes: string[] = [];
  let out: ManualDetails = { ...manual, features: [...new Set([...(manual.features ?? []), ...factsFromTitle(title)])].slice(0, 20) };
  let source: DetailsSource = "title";
  let categoryText = title;

  if (Date.now() < blockedUntil[store]) notes.push(`${store} is blocking this server, so its product page was not tried.`);
  else {
    try {
      const p = await read();
      if (p.asin && p.asin !== id) notes.push(`${store} showed another product (${p.asin}).`);
      else if (!p.title || (!p.features.length && !p.specs.length)) notes.push(`The ${store} page had no readable details.`);
      else {
        source = SOURCE_OF[store];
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
        notes.push(`Read from the ${store} page: ${p.features.length} features, ${p.specs.length} specs, ${p.images.length} images.`);
      }
    } catch (e) {
      if (e instanceof ScrapeBlockedError) blockedUntil[store] = Date.now() + BLOCK_PAUSE_MS;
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
  if (source === "title") notes.push("Only the details in the product list were used.");

  const categoryId = manual.categoryId ?? (await suggestCategoryId({ text: categoryText })) ?? undefined;
  return { manual: { ...out, categoryId, auto: { ...manual.auto, source } }, note: notes.join(" ") };
}
