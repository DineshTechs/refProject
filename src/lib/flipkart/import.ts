import "server-only";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { suggestCategoryId } from "@/lib/amazon/sync";
import { productSlugBase, uniqueSlug } from "@/lib/slug";
import { productSlugExists } from "@/lib/products/service";
import { autoFillDetails } from "@/lib/import/auto-details";
import { finishStoreImport, type ImportTracker } from "@/lib/import/finish";
import { applyManualMedia } from "@/lib/import/manual-media";
import type { ManualDetails } from "@/lib/import/pipeline";
import { fetchFlipkartHtml, parseFlipkartProductHtml } from "@/lib/scraper/flipkart-page";
import { routedLinkStatus } from "@/lib/affiliate/route";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import type { ImportJob, Prisma, Product } from "@prisma/client";
import { fetchFlipkartProduct, FlipkartApiError, flipkartConfigured, mapFlipkartDetails, mapFlipkartProduct } from "./api";
import { FLIPKART_HOSTS, FLIPKART_MARKETPLACE, FLIPKART_SHORT_HOSTS, flipkartPageUrl, inspectFlipkartUrl, withAffid } from "./url";

export class FlipkartImportError extends Error {}

/** Follows a Flipkart short link (fkrt.it, dl.flipkart.com/s/) to the product page, reading redirects only. */
export async function resolveFlipkartShortUrl(raw: string): Promise<string> {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const info = inspectFlipkartUrl(url);
    if (info.valid && !info.isShortLink) return url;
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (!FLIPKART_HOSTS.includes(host) && !FLIPKART_SHORT_HOSTS.includes(host)) break;
    const res = await fetch(u, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8000), cache: "no-store" }).catch(() => null);
    const next = res?.headers.get("location");
    if (!next) break;
    url = new URL(next, u).toString();
  }
  throw new FlipkartImportError("This Flipkart short link didn't lead to a product page. Paste the full product link (with ?pid=).");
}

/**
 * Imports a product from a Flipkart link with the Flipkart Affiliate API:
 * title, brand, description, image, specifications, category and the
 * Flipkart price. Without API credentials it saves what the admin entered
 * or the scraper read (for the AI Bulk Scraper, it collects the details itself).
 * A Flipkart product that is already attached to an Amazon product only gets
 * its price refreshed.
 */
export async function runFlipkartImport(job: ImportJob, t: ImportTracker, input: string, manual?: ManualDetails): Promise<{ status: "COMPLETED" | "PARTIAL"; productId: string }> {
  const fk = await getSettings("flipkart");

  // 1. Validate
  await t.set("validate", "running");
  let url = input.trim();
  let info = inspectFlipkartUrl(url);
  if (!info.valid) {
    await t.set("validate", "failed", info.error);
    throw new FlipkartImportError(info.error ?? "Not a Flipkart product link.");
  }
  await t.set("validate", "done", info.isShortLink ? "Flipkart short link" : "Flipkart product URL");

  // 2. Product id
  await t.set("asin", "running");
  const wasShort = info.isShortLink;
  if (wasShort) {
    try {
      url = await resolveFlipkartShortUrl(url);
    } catch (e) {
      await t.set("asin", "failed", (e as Error).message);
      throw e;
    }
    info = inspectFlipkartUrl(url);
  }
  const pid = info.pid!;
  // A short link is kept as given: it is what carries the attribution.
  const linkUrl = wasShort ? input.trim() : withAffid(url, fk.affiliateId);
  await db.importJob.update({ where: { id: job.id }, data: { asin: pid, marketplace: FLIPKART_MARKETPLACE } });
  await t.set("asin", "done", `Flipkart product ${pid}`);

  // 3. Duplicate check: a Flipkart product, or an Amazon product that already has this Flipkart link.
  await t.set("duplicate", "running");
  let product: Product | null = await db.product.findUnique({ where: { asin_marketplace: { asin: pid, marketplace: FLIPKART_MARKETPLACE } } });
  if (!product) {
    const owner = await db.affiliateLink.findFirst({ where: { marketplace: FLIPKART_MARKETPLACE, externalId: pid }, select: { product: true } });
    product = owner?.product ?? null;
  }
  // On a retry the product may be the one this job made, which still needs its content.
  const isExisting = !!product && !(job.productId === product.id && product.createdAt >= job.createdAt);
  await t.set("duplicate", isExisting ? "warning" : "done", isExisting ? "This product already exists; refreshing its Flipkart data instead of creating a duplicate." : "New product");

  // 4. Flipkart Affiliate API
  await t.set("api", "running");
  let body: unknown = null;
  let apiNote = "";
  if (!(await flipkartConfigured())) {
    await t.set("api", "skipped", manual?.auto ? "Flipkart API not set up (Flipkart Settings)." : "Flipkart API not set up (Flipkart Settings). Product saved with the details you entered.");
  } else {
    try {
      body = await fetchFlipkartProduct(pid);
    } catch (e) {
      if (!(e instanceof FlipkartApiError)) throw e;
      if (e.kind === "NOT_FOUND" && !isExisting && !manual?.title) {
        await t.set("api", "failed", e.message);
        throw new FlipkartImportError(e.message);
      }
      apiNote = `${e.message} `;
      if (!manual?.auto) await t.set("api", "warning", `${e.message} Complete the product by hand.`);
    }
  }
  const d = body ? mapFlipkartDetails(body) : null;
  const offer = body ? mapFlipkartProduct(pid, body) : null;

  // AI Bulk Scraper: without API data, find the details first, so the product is created from them.
  if (manual?.auto && !body) {
    if (!manual.auto.source && !product) {
      const page = flipkartPageUrl(url);
      const filled = await autoFillDetails(
        {
          store: "Flipkart",
          id: pid,
          read: async () => {
            if (!page) throw new Error("The link does not lead to a product page.");
            return parseFlipkartProductHtml(await fetchFlipkartHtml(page), pid);
          },
        },
        manual,
      );
      manual = filled.manual;
      apiNote += filled.note;
      await db.importJob.update({ where: { id: job.id }, data: { manualData: manual as Prisma.InputJsonValue } });
    }
    const source = manual.auto?.source;
    await t.set("api", source === "flipkart" ? "done" : "warning", apiNote.trim() || `Details already collected (${source ?? "none"}).`);
  }

  if (!product) {
    const title = (d?.title || manual?.title?.trim() || `Flipkart product ${pid}`).slice(0, 200);
    const brand = d?.brand || manual?.brand || null;
    const slug = await uniqueSlug(productSlugBase(title, brand), (s) => productSlugExists(s), `product-${pid.toLowerCase()}`);
    const categoryId =
      manual?.categoryId ||
      (await suggestCategoryId({ text: [title, ...(d?.categoryPath ?? []), ...(d?.keySpecs ?? [])].join(" ") }));
    product = await db.product.create({
      data: {
        asin: pid,
        marketplace: FLIPKART_MARKETPLACE,
        slug,
        title,
        sourceTitle: d?.title ?? null,
        brand,
        shortDescription: manual?.description || d?.description?.slice(0, 600) || null,
        sourceFeatures: d?.keySpecs.length ? d.keySpecs : (manual?.features ?? []).filter(Boolean),
        detailPageUrl: url,
        primaryCategoryId: categoryId || null,
        status: "DRAFT",
        dataSource: "MANUAL",
        language: (await getSettings("ai")).language,
      },
    });
    if (categoryId) await db.productCategory.create({ data: { productId: product.id, categoryId } }).catch(() => undefined);
    if (d?.images.length) {
      await db.productImage.createMany({
        data: d.images.map((u, i) => ({ productId: product!.id, url: u, alt: i === 0 ? manual?.imageAlt || title : title, source: "MANUAL_URL" as const, position: i, isPrimary: i === 0 })),
      });
    }
    if (d?.specs.length) {
      await db.productSpecification.createMany({
        data: d.specs.map((s, i) => ({ productId: product!.id, name: s.name, value: s.value, group: s.group, source: "MANUAL" as const, verified: true, position: i })),
      });
    }
  }
  // Images and specs the admin entered or the scraper read, where the API gave none.
  await applyManualMedia(product.id, manual);
  await db.importJob.update({ where: { id: job.id }, data: { productId: product.id } });

  // Flipkart link with the fresh price (one per product).
  const link = await db.affiliateLink.findFirst({ where: { productId: product.id, marketplace: FLIPKART_MARKETPLACE } });
  const affid = new URL(linkUrl).searchParams.get("affid");
  const offerData = offer
    ? {
        priceAmount: offer.priceAmount,
        priceCurrency: offer.priceCurrency,
        priceDisplay: offer.priceDisplay,
        mrpDisplay: offer.mrpDisplay,
        inStock: offer.inStock,
        offerFetchedAt: offer.priceDisplay ? new Date() : null,
      }
    : {};
  if (link) {
    await db.affiliateLink.update({ where: { id: link.id }, data: { externalId: link.externalId ?? pid, ...offerData } });
  } else {
    const state = routedLinkStatus({ marketplace: FLIPKART_MARKETPLACE, url: linkUrl, trackingTag: affid }, await getLinkRoutes());
    await db.affiliateLink.create({
      data: {
        productId: product.id,
        asin: product.asin,
        marketplace: FLIPKART_MARKETPLACE,
        url: linkUrl,
        externalId: pid,
        trackingTag: affid,
        isPrimary: false,
        ...state,
        lastCheckedAt: new Date(),
        priceAmount: null,
        priceCurrency: null,
        priceDisplay: null,
        mrpDisplay: null,
        inStock: null,
        offerFetchedAt: null,
        ...offerData,
      },
    });
    if (state.status !== "ACTIVE") t.warnings.push("The Flipkart link has no affiliate ID.");
  }
  if (body) {
    await t.set("api", "done", `Retrieved from Flipkart: ${d?.specs.length ?? 0} specs, ${d?.images.length ?? 0} image(s)${offer?.priceDisplay ? `, price ${offer.priceDisplay}` : ", no price"}.`);
  }

  return finishStoreImport(job, t, {
    store: "Flipkart",
    storeId: pid,
    productId: product.id,
    isExisting,
    manual,
    detailsRead: !!body || !manual?.auto || manual.auto.source === "flipkart",
  });
}
