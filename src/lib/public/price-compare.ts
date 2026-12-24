/**
 * Amazon vs Flipkart price comparison for a product page. A store's price is
 * only present when it came from that store's API and is still fresh; without
 * one the row shows a "Check Price" button. The lower price is only marked
 * when both stores have a price, so nothing is claimed that wasn't checked.
 */

export type StoreKey = "amazon" | "flipkart";

export type StoreOffer = {
  store: StoreKey;
  label: string;
  linkId: string;
  /** Direct store URL for phones (see appLinkUrl). */
  appUrl: string | null;
  price: { amount: number | null; display: string; at: Date; mrp?: string | null } | null;
  inStock?: boolean | null;
};

export type ComparisonRow = StoreOffer & { lowest: boolean; difference: number | null };

export function comparePrices(offers: StoreOffer[]): { rows: ComparisonRow[]; bothPriced: boolean } {
  const priced = offers.filter((o) => o.price?.amount != null && o.inStock !== false);
  const bothPriced = offers.length > 1 && priced.length === offers.length;
  const min = bothPriced ? Math.min(...priced.map((o) => o.price!.amount!)) : null;
  const tie = bothPriced && priced.every((o) => o.price!.amount === min);
  const rows = offers.map((o) => ({
    ...o,
    lowest: bothPriced && !tie && o.price!.amount === min,
    difference: bothPriced && min !== null && o.price!.amount! > min ? Math.round((o.price!.amount! - min) * 100) / 100 : null,
  }));
  return { rows, bothPriced };
}
