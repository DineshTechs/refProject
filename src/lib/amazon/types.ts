/**
 * Types for the Amazon Creators API (catalog v1). Field names follow the
 * official resource reference (lowerCamelCase). Every field is optional
 * because only requested resources are returned.
 */
export type DisplayValue<T = string> = { displayValue?: T; label?: string; locale?: string };
export type DisplayValues<T = string> = { displayValues?: T[]; label?: string; locale?: string };
export type Money = { amount?: number; currency?: string; displayAmount?: string };
export type ImageSize = { url?: string; height?: number; width?: number };
export type ImageSet = { small?: ImageSize; medium?: ImageSize; large?: ImageSize };
export type Dimension = { displayValue?: number; label?: string; locale?: string; unit?: string };

export type BrowseNode = {
  id?: string;
  displayName?: string;
  contextFreeName?: string;
  isRoot?: boolean;
  salesRank?: number;
  ancestor?: BrowseNode;
};

export type OfferListing = {
  price?: {
    money?: Money;
    pricePerUnit?: Money;
    savingBasis?: { money?: Money; savingBasisType?: string; savingBasisTypeLabel?: string };
    savings?: { money?: Money; percentage?: number };
  };
  availability?: { type?: string; message?: string; maxOrderQuantity?: number; minOrderQuantity?: number };
  condition?: { value?: string; subCondition?: string; conditionNote?: string };
  merchantInfo?: { id?: string; name?: string };
  isBuyBoxWinner?: boolean;
  type?: string;
  violatesMAP?: boolean;
};

export type CreatorsItem = {
  asin: string;
  detailPageURL?: string;
  parentASIN?: string;
  images?: { primary?: ImageSet; variants?: ImageSet[] | Record<string, ImageSet> };
  itemInfo?: {
    title?: DisplayValue;
    byLineInfo?: {
      brand?: DisplayValue;
      manufacturer?: DisplayValue;
      contributors?: { locale?: string; name?: string; role?: string; roleType?: string }[];
    };
    classifications?: { binding?: DisplayValue; productGroup?: DisplayValue };
    contentInfo?: {
      edition?: DisplayValue;
      languages?: { displayValues?: { displayValue?: string; type?: string }[] };
      pagesCount?: DisplayValue<number>;
      publicationDate?: DisplayValue;
    };
    contentRating?: { audienceRating?: DisplayValue };
    externalIds?: { eans?: DisplayValues; upcs?: DisplayValues; isbns?: DisplayValues };
    features?: DisplayValues;
    manufactureInfo?: { itemPartNumber?: DisplayValue; model?: DisplayValue; warranty?: DisplayValue };
    productInfo?: {
      color?: DisplayValue;
      size?: DisplayValue;
      unitCount?: DisplayValue<number>;
      isAdultProduct?: DisplayValue<boolean>;
      itemDimensions?: { height?: Dimension; length?: Dimension; weight?: Dimension; width?: Dimension };
      releaseDate?: DisplayValue;
    };
    technicalInfo?: { formats?: DisplayValues; energyEfficiencyClass?: DisplayValue };
  };
  browseNodeInfo?: { browseNodes?: BrowseNode[]; websiteSalesRank?: { displayName?: string; contextFreeName?: string; salesRank?: number } };
  offersV2?: { listings?: OfferListing[] };
};

export type CreatorsError = { code?: string; message?: string };

export type GetItemsResult = { items: CreatorsItem[]; errors: CreatorsError[] };

export type VariationsResult = {
  items: { asin: string; detailPageURL?: string; title?: string; attributes: { name: string; value: string }[] }[];
  summary: {
    pageCount?: number;
    variationCount?: number;
    lowestPrice?: Money;
    highestPrice?: Money;
    dimensions: { name?: string; displayName?: string; values: string[] }[];
  } | null;
};
