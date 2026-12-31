import "server-only";
import { db } from "@/lib/db";

/**
 * Corrects starter texts that made claims the site cannot back up: product facts from
 * Amazon's official API, every text reviewed by an editor, and "trending with our readers".
 * Only the original starter sentences are replaced, so anything the owner rewrote stays.
 * The corrected texts are also in prisma/seed-content.ts.
 */
export const TEXT_FIXES: Record<string, [from: string, to: string][]> = {
  "about": [
    [
      "research products before buying on Amazon.in. We organise verified product information, explain specifications in plain language and publish buying guides that compare options side by side.",
      "research products before buying on Amazon.in, Flipkart and Myntra. We organise product information, explain specifications in plain language and publish buying guides that compare options.",
    ],
    [
      "- Product facts such as titles, specifications and images come from Amazon's official Product Advertising data (the Amazon Creators API) or are entered by our editors from the manufacturer's published information.",
      "- Product facts such as titles, specifications and images come from the product's public listing on Amazon.in, Flipkart or Myntra, or from the manufacturer's published information.",
    ],
    [
      "- Editorial text is written with the help of AI tools and reviewed by our editors. We clearly separate verified product facts from our commentary.",
      "- Descriptions, pros and cons, and guides are written with the help of AI tools, based on those facts. Some pages are published after automated checks rather than after a person has read them. [How we research](/how-we-research) explains this in more detail.",
    ],
    [
      "We are a participant in the Amazon Associates Programme. As an Amazon Associate I earn from qualifying purchases. This never changes the price you pay. We are not owned, operated, sponsored or endorsed by Amazon.",
      "We are a participant in the Amazon Associates Programme. As an Amazon Associate I earn from qualifying purchases. We may also earn a commission when you buy from Flipkart or Myntra through our links. This never changes the price you pay. We are not owned, operated, sponsored or endorsed by any of these stores.",
    ],
  ],
  "how-we-research": [
    [
      "- Titles, specifications, images, prices and availability come from Amazon's official product data (the Amazon Creators API), or are entered by our editors from the manufacturer's published information.",
      "- Titles, specifications and images come from the product's public listing on Amazon.in, Flipkart or Myntra, or from the manufacturer's published information.",
    ],
    [
      "- A product page is only marked complete when its core facts come from these sources. Pages with missing facts stay as drafts.",
      "- Listings can be incomplete or wrong. Please check the details that matter to you on the store's page before you buy.",
    ],
    [
      "- Prices and availability are shown with the date and time they were retrieved, because they change often. Where we cannot show them reliably, we leave them out.",
      "- Prices and availability change often. We show a price only when we have a recent one from the store, with the date and time. Otherwise we link you to the store for today's price.",
    ],
    [
      "- Buying guides, comparisons and gift ideas are written with the help of AI tools and reviewed by our editors before they are published.",
      "- Product pages, buying guides, comparisons and gift ideas are written with the help of AI tools, based on the facts above. Some pages are published after automated checks rather than after a person has read them.",
    ],
    [
      "- We keep verified facts separate from our own commentary, and we explain specifications in plain language.",
      "- Pros, cons and verdicts are opinions based on published specifications. We explain those specifications in plain language.",
    ],
    [
      "We earn a commission from qualifying purchases through our Amazon links (see our",
      "We earn a commission from qualifying purchases through our store links (see our",
    ],
  ],
};

export function fixText(slug: string, content: string) {
  return (TEXT_FIXES[slug] ?? []).reduce((text, [from, to]) => text.replace(from, () => to), content);
}

/** Runs at start-up. Does nothing once the texts are corrected. Returns how many records changed. */
export async function fixStarterTexts() {
  let changed = 0;
  const pages = await db.page.findMany({ where: { slug: { in: Object.keys(TEXT_FIXES) } }, select: { id: true, slug: true, content: true } });
  for (const p of pages) {
    const content = fixText(p.slug, p.content);
    if (content === p.content) continue;
    // Matching the old text too means an edit saved in the meantime is never overwritten.
    changed += (await db.page.updateMany({ where: { id: p.id, content: p.content }, data: { content } })).count;
  }
  const trending = await db.homepageSection.updateMany({
    where: { type: "TRENDING_PRODUCTS", title: "Trending now", subtitle: "Products our readers are researching" },
    data: { title: "Featured products", subtitle: null },
  });
  return changed + trending.count;
}
