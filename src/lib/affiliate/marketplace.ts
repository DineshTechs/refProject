import { FLIPKART_MARKETPLACE } from "@/lib/flipkart/url";
import { MYNTRA_MARKETPLACE } from "@/lib/myntra/url";

/** Every link and product has a marketplace: an Amazon marketplace code, or one of these stores. */
export const OTHER_STORES: string[] = [FLIPKART_MARKETPLACE, MYNTRA_MARKETPLACE];

export const isAmazonMarketplace = (marketplace: string) => !OTHER_STORES.includes(marketplace);

export const isAmazonLink = (l: { marketplace: string }) => isAmazonMarketplace(l.marketplace);

/** Prisma filter for Amazon links (or products) only. */
export const AMAZON_ONLY = { marketplace: { notIn: OTHER_STORES } };
