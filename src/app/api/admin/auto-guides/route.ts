import { z } from "zod";
import { AmazonUrlError, parseAmazonInput, resolveShortUrl } from "@/lib/amazon/url";
import { aiConfigured } from "@/lib/ai/client";
import { adminRoute, apiError, json, readJson } from "@/lib/api";
import { hasPermission } from "@/lib/auth/permissions";
import { EditorialError } from "@/lib/content/editorial";
import { FlipkartImportError, resolveFlipkartShortUrl } from "@/lib/flipkart/import";
import { isFlipkartHost } from "@/lib/flipkart/url";
import { addPictures, AutoGuideError, autoGuideStatus, continueWithProducts, MAX_GUIDES_AT_ONCE, publishWithProducts, removeGuideJob, retryGuide, startGuideFromTitle, startGuides, startTopicSearch } from "@/lib/guides/auto";
import { MAX_BUDGET, MIN_BUDGET } from "@/lib/guides/topic";
import { storeLink } from "@/lib/guides/web-products";
import { MyntraImportError, resolveMyntraShortUrl } from "@/lib/myntra/import";
import { isMyntraHost } from "@/lib/myntra/url";
import { STORE_KEYS } from "@/lib/scraper/stores";
import { rateLimit } from "@/lib/rate-limit";
import type { ListItem } from "@/lib/scraper/amazon-list";
import { listItemSchema, storeImageSchema } from "@/lib/scraper/query-schema";

const id = z.string().min(1).max(60);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("search") }),
  z.object({
    action: z.literal("create"),
    topics: z
      .array(z.object({ product: z.string().trim().min(2).max(60), budget: z.number().int().min(MIN_BUDGET).max(MAX_BUDGET) }))
      .min(1, "Choose at least one topic.")
      .max(MAX_GUIDES_AT_ONCE),
    stores: z.array(z.enum(STORE_KEYS)).min(1).max(STORE_KEYS.length),
    count: z.number().int().min(3).max(10),
    publish: z.boolean(),
  }),
  /** One guide from the title typed in the guide editor. */
  z.object({ action: z.literal("title"), title: z.string().trim().min(5, "Enter a title first.").max(150), language: z.enum(["en", "hi"]) }),
  /** Products read in the browser from a copied store page. */
  z.object({ action: z.literal("paste"), id, items: z.array(listItemSchema).min(1).max(100) }),
  /** Links the admin found for recommended models. */
  z.object({ action: z.literal("links"), id, links: z.array(z.object({ model: z.string().trim().min(1).max(100), url: z.string().trim().min(1).max(2048) })).min(1).max(10) }),
  /** Pictures read in the browser from a copied store page. */
  z.object({ action: z.literal("pictures"), id, images: z.array(z.object({ id, url: storeImageSchema })).min(1).max(20) }),
  z.object({ action: z.literal("retry"), id }),
  z.object({ action: z.literal("remove"), id }),
  z.object({ action: z.literal("publish"), id }),
]);

async function productFromLink({ model, url }: { model: string; url: string }): Promise<ListItem> {
  let page = url;
  if (isFlipkartHost(url)) page = await resolveFlipkartShortUrl(url);
  else if (isMyntraHost(url)) page = await resolveMyntraShortUrl(url);
  else {
    const parsed = parseAmazonInput(url);
    if (parsed.kind === "asin") return { asin: parsed.asin, title: model, image: null };
    if (parsed.kind === "short-url") page = (await resolveShortUrl(parsed.url)).toString();
  }
  const link = storeLink(page, model);
  if (!link) throw new AutoGuideError(`${model}: use the link of its product page.`);
  return { asin: link.asin, title: model, image: null, ...(link.url ? { url: link.url } : {}) };
}

/** GET /api/admin/auto-guides — the latest topics and the guides being made. */
export const GET = adminRoute(async () => json(await autoGuideStatus()), "guides");

/** POST /api/admin/auto-guides — search for topics, and start, continue or publish automatic guides. */
export const POST = adminRoute(async (req, _ctx, admin) => {
  // Making a guide imports products, and publishing it publishes them.
  if (!hasPermission(admin, "products")) return apiError("You need the Products permission for this.", 403);
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);
  const body = parsed.data;
  try {
    switch (body.action) {
      case "search": {
        if (!(await aiConfigured())) return apiError("Add an AI key in AI Settings first.", 409);
        const limit = await rateLimit(`guide-topics:${admin.id}`, 5, 600);
        if (!limit.ok) return apiError("Wait a few minutes before searching again.", 429);
        await startTopicSearch();
        break;
      }
      case "title":
      case "create": {
        if (!(await aiConfigured())) return apiError("Add an AI key in AI Settings first.", 409);
        const limit = await rateLimit(`auto-guides:${admin.id}`, 10, 600);
        if (!limit.ok) return apiError("Too many guides started. Wait a few minutes and try again.", 429);
        if (body.action === "title") {
          await startGuideFromTitle(body, { stores: [...STORE_KEYS], count: 5, publish: false, adminId: admin.id });
          return json({ ok: true }, 202);
        }
        const { topics, stores, count, publish } = body;
        return json(await startGuides(topics, { stores, count, publish, adminId: admin.id }), 202);
      }
      case "paste":
        await continueWithProducts(body.id, body.items);
        break;
      case "links":
        await continueWithProducts(body.id, await Promise.all(body.links.map(productFromLink)));
        break;
      case "pictures":
        await addPictures(body.id, body.images);
        break;
      case "retry":
        await retryGuide(body.id);
        break;
      case "remove":
        await removeGuideJob(body.id);
        break;
      case "publish":
        await publishWithProducts(body.id, admin.id);
        break;
    }
    return json({ ok: true });
  } catch (e) {
    if (e instanceof AutoGuideError || e instanceof EditorialError || e instanceof AmazonUrlError || e instanceof FlipkartImportError || e instanceof MyntraImportError) return apiError(e.message, 409);
    throw e;
  }
}, "guides");
