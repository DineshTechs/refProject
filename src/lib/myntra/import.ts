import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { routedLinkStatus } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { autoFillDetails } from "@/lib/import/auto-details";
import { finishStoreImport, type ImportTracker } from "@/lib/import/finish";
import { applyManualMedia } from "@/lib/import/manual-media";
import type { ManualDetails } from "@/lib/import/pipeline";
import { productSlugExists } from "@/lib/products/service";
import { fetchMyntraHtml, parseMyntraProductHtml } from "@/lib/scraper/myntra-page";
import { productSlugBase, uniqueSlug } from "@/lib/slug";
import type { ImportJob, Prisma, Product } from "@prisma/client";
import { inspectMyntraUrl, isMyntraHost, MYNTRA_MARKETPLACE, myntraNameFromUrl } from "./url";

export class MyntraImportError extends Error {}

/** Follows a Myntra app share link (myntr.it) to the product page, reading redirects only. */
export async function resolveMyntraShortUrl(raw: string): Promise<string> {
  let url = raw.trim().replace(/^http:/i, "https:");
  for (let hop = 0; hop < 4; hop++) {
    const info = inspectMyntraUrl(url);
    if (info.valid && !info.isShortLink) return url;
    if (!isMyntraHost(url)) break;
    const res = await fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8000), cache: "no-store" }).catch(() => null);
    const next = res?.headers.get("location");
    if (!next) break;
    url = new URL(next, url).toString().replace(/^http:/i, "https:");
  }
  throw new MyntraImportError("This Myntra short link didn't lead to a product page. Open it and paste the full product link (it ends in a number and /buy).");
}

/**
 * Imports a product from a Myntra link. Myntra has no product API, so the
 * details come from what the admin entered or the scraper read, else from
 * Myntra's own page, else from the product's name in the link. A Myntra
 * product already attached to another store's product is not made twice.
 */
export async function runMyntraImport(job: ImportJob, t: ImportTracker, input: string, manual?: ManualDetails): Promise<{ status: "COMPLETED" | "PARTIAL"; productId: string }> {
  // 1. Validate
  await t.set("validate", "running");
  let info = inspectMyntraUrl(input);
  if (!info.valid) {
    await t.set("validate", "failed", info.error);
    throw new MyntraImportError(info.error ?? "Not a Myntra product link.");
  }
  await t.set("validate", "done", info.isShortLink ? "Myntra short link" : "Myntra product URL");

  // 2. Product id. The plain product page is stored, never the short link: attribution is added at the click.
  await t.set("asin", "running");
  if (info.isShortLink) {
    try {
      info = inspectMyntraUrl(await resolveMyntraShortUrl(input));
    } catch (e) {
      await t.set("asin", "failed", (e as Error).message);
      throw e;
    }
  }
  const id = info.id!;
  const page = info.page!;
  await db.importJob.update({ where: { id: job.id }, data: { asin: id, marketplace: MYNTRA_MARKETPLACE } });
  await t.set("asin", "done", `Myntra product ${id}`);

  // 3. Duplicate check: a Myntra product, or another store's product that already has this Myntra link.
  await t.set("duplicate", "running");
  let product: Product | null = await db.product.findUnique({ where: { asin_marketplace: { asin: id, marketplace: MYNTRA_MARKETPLACE } } });
  if (!product) {
    const owner = await db.affiliateLink.findFirst({ where: { marketplace: MYNTRA_MARKETPLACE, externalId: id }, select: { product: true } });
    product = owner?.product ?? null;
  }
  // On a retry the product may be the one this job made, which still needs its content.
  const isExisting = !!product && !(job.productId === product.id && product.createdAt >= job.createdAt);
  await t.set("duplicate", isExisting ? "warning" : "done", isExisting ? "This product already exists, so no duplicate was made." : "New product");

  // 4. Details
  const automatic = !!manual?.auto;
  await t.set("api", "running");
  let detailsRead = !!manual?.title && !manual.auto;
  if (product) {
    detailsRead ||= isExisting || manual?.auto?.source === "myntra";
    await t.set("api", "skipped", "Details already saved.");
  } else if (detailsRead) {
    await t.set("api", "skipped", "Saved with the details you entered (Myntra has no product API).");
  } else {
    if (!manual?.auto?.source) {
      const filled = await autoFillDetails(
        { store: "Myntra", id, read: async () => parseMyntraProductHtml(await fetchMyntraHtml(page)) },
        { ...manual, title: manual?.title || (myntraNameFromUrl(page) ?? undefined) },
      );
      manual = filled.manual;
      await db.importJob.update({ where: { id: job.id }, data: { manualData: manual as Prisma.InputJsonValue } });
      await t.set("api", manual.auto?.source === "myntra" ? "done" : "warning", filled.note);
    } else {
      await t.set("api", manual.auto.source === "myntra" ? "done" : "warning", `Details already collected (${manual.auto.source}).`);
    }
    detailsRead = manual.auto?.source === "myntra";
  }

  if (!product) {
    const title = (manual?.title?.trim() || `Myntra product ${id}`).slice(0, 200);
    const brand = manual?.brand || null;
    const slug = await uniqueSlug(productSlugBase(title, brand), (s) => productSlugExists(s), `product-${id}`);
    const categoryId = manual?.categoryId || (await suggestCategoryId({ text: [title, ...(manual?.features ?? []).slice(0, 3)].join(" ") }));
    product = await db.product.create({
      data: {
        asin: id,
        marketplace: MYNTRA_MARKETPLACE,
        slug,
        title,
        sourceTitle: detailsRead ? title : null,
        brand,
        shortDescription: manual?.description || null,
        sourceFeatures: (manual?.features ?? []).filter(Boolean),
        detailPageUrl: page,
        primaryCategoryId: categoryId || null,
        status: "DRAFT",
        dataSource: "MANUAL",
        language: (await getSettings("ai")).language,
      },
    });
    if (categoryId) await db.productCategory.create({ data: { productId: product.id, categoryId } }).catch(() => undefined);
  }
  await applyManualMedia(product.id, manual);
  await db.importJob.update({ where: { id: job.id }, data: { productId: product.id } });

  // Myntra link (one per product).
  if (!(await db.affiliateLink.count({ where: { productId: product.id, marketplace: MYNTRA_MARKETPLACE } }))) {
    const state = routedLinkStatus({ marketplace: MYNTRA_MARKETPLACE, url: page }, await getLinkRoutes());
    await db.affiliateLink.create({
      data: { productId: product.id, asin: product.asin, marketplace: MYNTRA_MARKETPLACE, url: page, externalId: id, isPrimary: false, ...state, lastCheckedAt: new Date() },
    });
    if (state.status !== "ACTIVE") t.warnings.push("The Myntra link earns nothing yet: add your Cuelinks ID.");
  }

  return finishStoreImport(job, t, { store: "Myntra", storeId: id, productId: product.id, isExisting, manual: automatic ? manual : { ...manual, auto: undefined }, detailsRead });
}
