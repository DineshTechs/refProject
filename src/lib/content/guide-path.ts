/** Public URL of a buying guide or gift idea page. */
export function guidePath(g: { kind: "BUYING" | "GIFT"; slug: string }) {
  return g.kind === "GIFT" ? `/gifts/${g.slug}` : `/guides/${g.slug}`;
}

export const GIFT_TYPE_LABELS = {
  RECIPIENT: "Gifts by recipient",
  OCCASION: "Gifts by occasion",
  INTEREST: "Gifts by interest",
} as const;
