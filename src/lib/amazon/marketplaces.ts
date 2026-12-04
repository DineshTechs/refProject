/**
 * Supported Amazon marketplaces. Add an entry here (plus a settings option) to
 * support another marketplace. Values verified against the Creators API
 * locale reference (2026-12).
 */
export type MarketplaceCode = "IN";

export type Marketplace = {
  code: MarketplaceCode;
  name: string;
  /** Value for the Creators API `marketplace` field and `x-marketplace` header. */
  apiMarketplace: string;
  /** Primary storefront host. */
  host: string;
  /** Hosts accepted as product URLs for this marketplace. */
  hosts: string[];
  currency: string;
  languages: { en: string; hi?: string };
  /** Login with Amazon token endpoint for this marketplace's credential region. */
  tokenEndpoint: string;
  region: "NA" | "EU" | "FE";
  /** Text shown near prices, as required by the Associates agreement for this locale. */
  storeLabel: string;
};

export const MARKETPLACES: Record<MarketplaceCode, Marketplace> = {
  IN: {
    code: "IN",
    name: "Amazon India",
    apiMarketplace: "www.amazon.in",
    host: "www.amazon.in",
    hosts: ["amazon.in", "www.amazon.in", "m.amazon.in", "smile.amazon.in"],
    currency: "INR",
    languages: { en: "en_IN", hi: "hi_IN" },
    tokenEndpoint: "https://api.amazon.co.uk/auth/o2/token",
    region: "EU",
    storeLabel: "Amazon.in",
  },
};

/** Short-link hosts that redirect to a marketplace product page. */
export const SHORT_LINK_HOSTS = ["amzn.to", "amzn.in", "a.co", "amzn.eu"];

export function marketplaceForHost(host: string): Marketplace | null {
  const h = host.toLowerCase();
  for (const mp of Object.values(MARKETPLACES)) {
    if (mp.hosts.includes(h)) return mp;
  }
  return null;
}

export function getMarketplace(code: string): Marketplace {
  const mp = MARKETPLACES[code as MarketplaceCode];
  if (!mp) throw new Error(`Unsupported marketplace: ${code}`);
  return mp;
}

/** Hosts we recognise as Amazon but do not (yet) support, for helpful errors. */
export const KNOWN_UNSUPPORTED_AMAZON_HOSTS = /(^|\.)amazon\.(com|co\.uk|de|fr|it|es|ca|com\.au|co\.jp|com\.mx|com\.br|nl|se|pl|sg|ae|sa|eg|com\.tr|com\.be|ie)$/i;
