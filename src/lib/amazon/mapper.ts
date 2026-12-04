import type { BrowseNode, CreatorsItem, ImageSet, OfferListing } from "@/lib/amazon/types";

export type MappedSpec = { name: string; value: string; group: string };
export type MappedImage = { url: string; width: number | null; height: number | null };

export type MappedItem = {
  asin: string;
  title: string | null;
  brand: string | null;
  manufacturer: string | null;
  model: string | null;
  features: string[];
  detailPageUrl: string | null;
  parentAsin: string | null;
  images: MappedImage[];
  specs: MappedSpec[];
  browseNodes: { id: string; name: string; path: string[] }[];
  offer: {
    amount: number | null;
    currency: string | null;
    display: string | null;
    savingsDisplay: string | null;
    availabilityType: string | null;
    availabilityText: string | null;
    merchant: string | null;
  } | null;
  isAdult: boolean;
};

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim() || null;

function formatDim(d?: { displayValue?: number; unit?: string }) {
  if (d?.displayValue === undefined || d.displayValue === null) return null;
  const v = Math.round(d.displayValue * 100) / 100;
  return `${v}${d.unit ? ` ${d.unit.toLowerCase()}` : ""}`;
}

function nodePath(node: BrowseNode): string[] {
  const path: string[] = [];
  let n: BrowseNode | undefined = node;
  let guard = 0;
  while (n && guard++ < 20) {
    const name = n.contextFreeName ?? n.displayName;
    if (name) path.unshift(name);
    n = n.ancestor;
  }
  return path;
}

function pickOffer(listings: OfferListing[] | undefined): OfferListing | null {
  if (!listings?.length) return null;
  return listings.find((l) => l.isBuyBoxWinner) ?? listings[0];
}

function imageList(primary?: ImageSet, variants?: ImageSet[] | Record<string, ImageSet>): MappedImage[] {
  const sets: ImageSet[] = [];
  if (primary) sets.push(primary);
  if (Array.isArray(variants)) sets.push(...variants);
  else if (variants && typeof variants === "object") sets.push(...Object.values(variants));
  const seen = new Set<string>();
  const out: MappedImage[] = [];
  for (const s of sets) {
    const img = s.large ?? s.medium ?? s.small;
    if (!img?.url || seen.has(img.url)) continue;
    if (!img.url.startsWith("https://")) continue;
    seen.add(img.url);
    out.push({ url: img.url, width: img.width ?? null, height: img.height ?? null });
  }
  return out;
}

/** Maps a Creators API item to verified product fields. Nothing is inferred. */
export function mapCreatorsItem(item: CreatorsItem): MappedItem {
  const info = item.itemInfo ?? {};
  const specs: MappedSpec[] = [];
  const push = (group: string, name: string, value: string | null | undefined) => {
    const v = clean(value ?? null);
    if (v) specs.push({ group, name, value: v });
  };

  push("General", "Brand", info.byLineInfo?.brand?.displayValue);
  push("General", "Manufacturer", info.byLineInfo?.manufacturer?.displayValue);
  push("General", "Model", info.manufactureInfo?.model?.displayValue);
  push("General", "Part number", info.manufactureInfo?.itemPartNumber?.displayValue);
  push("General", "Colour", info.productInfo?.color?.displayValue);
  push("General", "Size", info.productInfo?.size?.displayValue);
  if (info.productInfo?.unitCount?.displayValue) push("General", "Number of items", String(info.productInfo.unitCount.displayValue));
  push("General", "Warranty", info.manufactureInfo?.warranty?.displayValue);
  const dims = info.productInfo?.itemDimensions;
  if (dims) {
    const lwh = [formatDim(dims.length), formatDim(dims.width), formatDim(dims.height)].filter(Boolean);
    if (lwh.length) push("Physical", "Dimensions (L × W × H)", lwh.join(" × "));
    push("Physical", "Weight", formatDim(dims.weight));
  }
  if (info.productInfo?.releaseDate?.displayValue) {
    const d = new Date(info.productInfo.releaseDate.displayValue);
    if (!Number.isNaN(d.getTime())) push("General", "Release date", d.toISOString().slice(0, 10));
  }
  push("Technical", "Energy efficiency class", info.technicalInfo?.energyEfficiencyClass?.displayValue);
  if (info.technicalInfo?.formats?.displayValues?.length) push("Technical", "Formats", info.technicalInfo.formats.displayValues.join(", "));
  push("General", "Binding", info.classifications?.binding?.displayValue);
  push("General", "Product group", info.classifications?.productGroup?.displayValue);
  if (info.contentInfo?.pagesCount?.displayValue) push("Content", "Pages", String(info.contentInfo.pagesCount.displayValue));
  push("Content", "Edition", info.contentInfo?.edition?.displayValue);
  if (info.contentInfo?.publicationDate?.displayValue) {
    const d = new Date(info.contentInfo.publicationDate.displayValue);
    if (!Number.isNaN(d.getTime())) push("Content", "Publication date", d.toISOString().slice(0, 10));
  }
  const langs = info.contentInfo?.languages?.displayValues?.map((l) => l.displayValue).filter(Boolean);
  if (langs?.length) push("Content", "Languages", [...new Set(langs)].join(", "));
  const authors = info.byLineInfo?.contributors?.filter((c) => c.name).map((c) => `${c.name}${c.role ? ` (${c.role})` : ""}`);
  if (authors?.length) push("Content", "Contributors", authors.slice(0, 6).join(", "));
  if (info.externalIds?.isbns?.displayValues?.length) push("Identifiers", "ISBN", info.externalIds.isbns.displayValues[0]);
  if (info.externalIds?.eans?.displayValues?.length) push("Identifiers", "EAN", info.externalIds.eans.displayValues[0]);
  push("Identifiers", "ASIN", item.asin);

  const offer = pickOffer(item.offersV2?.listings);
  const money = offer?.price?.money;
  const savings = offer?.price?.savings;

  return {
    asin: item.asin,
    title: clean(info.title?.displayValue),
    brand: clean(info.byLineInfo?.brand?.displayValue),
    manufacturer: clean(info.byLineInfo?.manufacturer?.displayValue),
    model: clean(info.manufactureInfo?.model?.displayValue),
    features: (info.features?.displayValues ?? []).map((f) => clean(f)).filter((f): f is string => !!f),
    detailPageUrl: item.detailPageURL ?? null,
    parentAsin: item.parentASIN ?? null,
    images: imageList(item.images?.primary, item.images?.variants),
    specs,
    browseNodes: (item.browseNodeInfo?.browseNodes ?? [])
      .filter((n) => n.id)
      .map((n) => ({ id: n.id!, name: n.contextFreeName ?? n.displayName ?? "", path: nodePath(n) })),
    offer: offer
      ? {
          amount: typeof money?.amount === "number" ? money.amount : null,
          currency: money?.currency ?? null,
          display: money?.displayAmount ?? null,
          savingsDisplay:
            savings?.money?.displayAmount && savings.percentage ? `Save ${savings.money.displayAmount} (${savings.percentage}%)` : null,
          availabilityType: offer.availability?.type ?? null,
          availabilityText: offer.availability?.message ?? null,
          merchant: offer.merchantInfo?.name ?? null,
        }
      : null,
    isAdult: info.productInfo?.isAdultProduct?.displayValue === true,
  };
}
