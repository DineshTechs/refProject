import { z } from "zod";
import { FLIPKART_PID_RE, inspectFlipkartUrl } from "@/lib/flipkart/url";
import { DEPARTMENTS, SEARCH_SORTS, TRENDS } from "@/lib/scraper/amazon-list";
import { inspectMyntraUrl, MYNTRA_ID_RE } from "@/lib/myntra/url";
import { FLIPKART_DEPARTMENTS, FLIPKART_SORTS, FLIPKART_TRENDS } from "@/lib/scraper/flipkart-list";
import { MYNTRA_DEPARTMENTS, MYNTRA_SORTS, MYNTRA_TRENDS } from "@/lib/scraper/myntra-list";

export const MAX_AUTO_PRODUCTS = 50;

const keys = <T extends string>(list: readonly { key: T }[]) => list.map((i) => i.key) as [T, ...T[]];

const querySchema = <S extends string, T extends string, D extends string>(
  sorts: readonly { key: S }[],
  trends: readonly { key: T }[],
  departments: readonly { key: D }[],
) =>
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("search"),
      keyword: z.string().trim().min(2, "Enter a category or keyword.").max(100),
      sort: z.enum(keys(sorts)),
    }),
    z.object({ kind: z.literal("trend"), trend: z.enum(keys(trends)), department: z.enum(keys(departments)) }),
  ]);

export const storeQuerySchema = z.discriminatedUnion("store", [
  z.object({ store: z.literal("amazon"), query: querySchema(SEARCH_SORTS, TRENDS, DEPARTMENTS) }),
  z.object({ store: z.literal("flipkart"), query: querySchema(FLIPKART_SORTS, FLIPKART_TRENDS, FLIPKART_DEPARTMENTS) }),
  z.object({ store: z.literal("myntra"), query: querySchema(MYNTRA_SORTS, MYNTRA_TRENDS, MYNTRA_DEPARTMENTS) }),
]);

const title = z.string().trim().min(1).max(250);
const imageFrom = (host: RegExp) => z.string().max(500).regex(host).nullable();

const amazonItemSchema = z.object({
  asin: z.string().regex(/^[A-Z0-9]{10}$/),
  title,
  image: imageFrom(/^https:\/\/([a-z0-9-]+\.)*(media-amazon|ssl-images-amazon)\.com\//i),
});

const flipkartItemSchema = z
  .object({
    asin: z.string().regex(FLIPKART_PID_RE),
    title,
    image: imageFrom(/^https:\/\/([a-z0-9-]+\.)*flixcart\.com\//i),
    url: z.string().max(1000).startsWith("https://"),
    features: z.array(z.string().trim().max(300)).max(10).optional(),
  })
  .refine((i) => inspectFlipkartUrl(i.url).pid === i.asin, "The Flipkart link does not match the product.");

const myntraItemSchema = z
  .object({
    asin: z.string().regex(MYNTRA_ID_RE),
    title,
    image: imageFrom(/^https:\/\/([a-z0-9-]+\.)*myntassets\.com\//i),
    url: z.string().max(1000).startsWith("https://"),
    features: z.array(z.string().trim().max(300)).max(10).optional(),
  })
  .refine((i) => inspectMyntraUrl(i.url).id === i.asin, "The Myntra link does not match the product.");

/** A product picture on a image server. */
export const storeImageSchema = z.string().max(500).regex(/^https:\/\/([a-z0-9-]+\.)*(?:(?:media-amazon|ssl-images-amazon)\.com|flixcart\.com|myntassets\.com)\//i);

/** One product found on a store's list page. Only Flipkart and Myntra items carry a link. */
export const listItemSchema = z.union([flipkartItemSchema, myntraItemSchema, amazonItemSchema]);
