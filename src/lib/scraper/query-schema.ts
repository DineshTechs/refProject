import { z } from "zod";
import { DEPARTMENTS, SEARCH_SORTS, TRENDS, type Department, type SearchSort, type Trend } from "@/lib/scraper/amazon-list";

export const MAX_AUTO_PRODUCTS = 50;

const keys = <T extends string>(list: readonly { key: T }[]) => list.map((i) => i.key) as [T, ...T[]];

export const listQuerySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("search"),
    keyword: z.string().trim().min(2, "Enter a category or keyword.").max(100),
    sort: z.enum(keys<SearchSort>(SEARCH_SORTS)),
  }),
  z.object({ kind: z.literal("trend"), trend: z.enum(keys<Trend>(TRENDS)), department: z.enum(keys<Department>(DEPARTMENTS)) }),
]);

export const listItemSchema = z.object({
  asin: z.string().regex(/^[A-Z0-9]{10}$/),
  title: z.string().trim().min(1).max(250),
  image: z
    .string()
    .max(500)
    .regex(/^https:\/\/([a-z0-9-]+\.)*(media-amazon|ssl-images-amazon)\.com\//i)
    .nullable(),
});
