import "server-only";
import { AMAZON_LINKS, isFlipkartLink } from "@/lib/flipkart/url";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getItems, OFFER_RESOURCES, CreatorsApiError } from "@/lib/amazon/creators-api";
import { mapCreatorsItem, type MappedItem } from "@/lib/amazon/mapper";
import { normalizeText } from "@/lib/seo/text";
import type { Prisma } from "@prisma/client";

/** Writes verified Creators API data onto a product. Manual data is preserved. */
export async function applyApiData(productId: string, m: MappedItem, raw: unknown) {
  const amazon = await getSettings("amazon");
  const now = new Date();
  const product = await db.product.findUniqueOrThrow({ where: { id: productId }, include: { affiliateLinks: true, images: true } });

  await db.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: productId },
      data: {
        dataSource: "CREATORS_API",
        sourceTitle: m.title,
        brand: m.brand ?? product.brand,
        manufacturer: m.manufacturer ?? product.manufacturer,
        model: m.model ?? product.model,
        sourceFeatures: m.features,
        detailPageUrl: m.detailPageUrl,
        parentAsin: m.parentAsin,
        browseNodes: m.browseNodes as unknown as Prisma.InputJsonValue,
        apiPayload: raw as Prisma.InputJsonValue,
        apiFetchedAt: now,
        apiRefreshAfter: new Date(now.getTime() + amazon.itemCacheHours * 3600_000 * 0.8),
        priceAmount: m.offer?.amount ?? null,
        priceCurrency: m.offer?.currency ?? null,
        priceDisplay: m.offer?.display ?? null,
        savingsDisplay: m.offer?.savingsDisplay ?? null,
        availabilityType: m.offer?.availabilityType ?? null,
        availabilityText: m.offer?.availabilityText ?? null,
        offerFetchedAt: m.offer ? now : null,
      },
    });

    // Replace Amazon-sourced images, keep manual images after them.
    const existingAlt = new Map(product.images.map((i) => [i.url, i.alt]));
    await tx.productImage.deleteMany({ where: { productId, source: "AMAZON_API" } });
    const manualCount = product.images.filter((i) => i.source !== "AMAZON_API").length;
    if (m.images.length) {
      await tx.productImage.createMany({
        data: m.images.map((img, i) => ({
          productId,
          url: img.url,
          width: img.width,
          height: img.height,
          alt: existingAlt.get(img.url) ?? null,
          source: "AMAZON_API" as const,
          position: i,
          isPrimary: i === 0 && !product.images.some((x) => x.isPrimary && x.source !== "AMAZON_API"),
          fetchedAt: now,
        })),
      });
      if (manualCount) {
        await tx.productImage.updateMany({ where: { productId, source: { not: "AMAZON_API" } }, data: { position: { increment: m.images.length } } });
      }
    }

    // Replace API specs; keep manual specs (manual wins when names collide).
    const manualSpecs = await tx.productSpecification.findMany({ where: { productId, source: { not: "CREATORS_API" } } });
    const manualNames = new Set(manualSpecs.map((s) => s.name.toLowerCase()));
    await tx.productSpecification.deleteMany({ where: { productId, source: "CREATORS_API" } });
    // MongoDB has no skipDuplicates: drop names already kept and repeated names (unique on productId + name).
    const seen = new Set<string>();
    const apiSpecs = m.specs.filter((s) => {
      const k = s.name.toLowerCase();
      if (manualNames.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (apiSpecs.length) {
      await tx.productSpecification.createMany({
        data: apiSpecs.map((s, i) => ({
          productId,
          name: s.name,
          value: s.value,
          group: s.group,
          source: "CREATORS_API" as const,
          verified: true,
          position: i,
        })),
      });
    }

    // If no affiliate link exists yet, use the vended DetailPageURL unchanged (it carries the partner tag).
    if (!product.affiliateLinks.some((l) => !isFlipkartLink(l)) && m.detailPageUrl) {
      let tag: string | null = null;
      try {
        tag = new URL(m.detailPageUrl).searchParams.get("tag");
      } catch {
        /* ignore */
      }
      await tx.affiliateLink.create({
        data: {
          productId,
          asin: product.asin,
          marketplace: product.marketplace,
          url: m.detailPageUrl,
          trackingTag: tag,
          isPrimary: true,
          status: tag ? "ACTIVE" : "MISSING_TAG",
          lastCheckedAt: now,
        },
      });
    }
  });
}

/** Suggests a category from Amazon browse nodes and text (admin can change it). */
export async function suggestCategoryId(input: { browseNodes?: { id: string; name: string; path: string[] }[]; text: string }) {
  const cats = await db.category.findMany({ where: { isActive: true }, select: { id: true, name: true, slug: true, keywords: true, browseNodeIds: true, parentId: true } });
  const nodeIds = new Set((input.browseNodes ?? []).map((n) => n.id));
  const direct = cats.find((c) => c.browseNodeIds.some((id) => nodeIds.has(id)));
  if (direct) return direct.id;
  const haystack = ` ${normalizeText([input.text, ...(input.browseNodes ?? []).flatMap((n) => n.path)].join(" "))} `;
  let best: { id: string; score: number } | null = null;
  for (const c of cats) {
    let score = 0;
    for (const kw of [c.name, ...c.keywords]) {
      const k = normalizeText(kw);
      if (k && haystack.includes(` ${k} `)) score += k.split(" ").length + (c.parentId ? 0.5 : 0);
    }
    if (score > 0 && (!best || score > best.score)) best = { id: c.id, score };
  }
  return best?.id ?? null;
}

/**
 * Refreshes Amazon data for products whose cached data is getting stale
 * (offers ≤ 1 h, item info ≤ 24 h per Amazon's caching rules). Batches 10
 * ASINs per request to stay within the account's TPS/TPD limits.
 */
export async function refreshStaleProducts(limit = 50) {
  const amazon = await getSettings("amazon");
  const offerCutoff = new Date(Date.now() - amazon.offerCacheMinutes * 60_000 * 0.8);
  const now = new Date();
  const products = await db.product.findMany({
    where: {
      status: "PUBLISHED",
      dataSource: "CREATORS_API",
      OR: [{ apiRefreshAfter: { lte: now } }, ...(amazon.showPrices ? [{ offerFetchedAt: { lte: offerCutoff } }] : [])],
    },
    select: { id: true, asin: true, apiRefreshAfter: true, language: true },
    orderBy: { offerFetchedAt: "asc" },
    take: limit,
  });
  let refreshed = 0;
  const errors: string[] = [];
  for (let i = 0; i < products.length; i += 10) {
    const batch = products.slice(i, i + 10);
    const needsFull = batch.some((p) => !p.apiRefreshAfter || p.apiRefreshAfter <= now);
    try {
      const res = await getItems(
        batch.map((p) => p.asin),
        needsFull ? {} : { resources: OFFER_RESOURCES },
      );
      for (const item of res.items) {
        const p = batch.find((b) => b.asin === item.asin);
        if (!p) continue;
        const mapped = mapCreatorsItem(item);
        if (needsFull) {
          await applyApiData(p.id, mapped, item);
        } else {
          await db.product.update({
            where: { id: p.id },
            data: {
              priceAmount: mapped.offer?.amount ?? null,
              priceCurrency: mapped.offer?.currency ?? null,
              priceDisplay: mapped.offer?.display ?? null,
              savingsDisplay: mapped.offer?.savingsDisplay ?? null,
              availabilityType: mapped.offer?.availabilityType ?? null,
              availabilityText: mapped.offer?.availabilityText ?? null,
              offerFetchedAt: mapped.offer ? new Date() : null,
            },
          });
          // Image links are refreshed too (links may be cached ≤ 24 h).
          if (mapped.images.length) {
            await db.productImage.updateMany({ where: { productId: p.id, source: "AMAZON_API" }, data: { fetchedAt: new Date() } });
          }
        }
        // Amazon returned the item again, so clear an earlier "not accessible" mark.
        await db.affiliateLink.updateMany({
          where: { productId: p.id, ...AMAZON_LINKS, status: "BROKEN", statusNote: { contains: "accessible", mode: "insensitive" } },
          data: { status: "UNCHECKED", statusNote: null },
        });
        refreshed++;
      }
      for (const err of res.errors) {
        errors.push(`${err.code}: ${err.message}`);
        const m = err.message?.match(/\b([A-Z0-9]{10})\b/);
        if (m && err.code === "ItemNotAccessible") {
          await db.affiliateLink.updateMany({ where: { asin: m[1], ...AMAZON_LINKS }, data: { status: "BROKEN", statusNote: err.message ?? null, lastCheckedAt: new Date() } });
        }
      }
    } catch (e) {
      errors.push((e as Error).message);
      if (e instanceof CreatorsApiError && !e.retryable) break;
    }
  }
  return { checked: products.length, refreshed, errors };
}

/** True when Amazon-sourced content may still be displayed (cached ≤ itemCacheHours). */
export function amazonDataFresh(apiFetchedAt: Date | null | undefined, itemCacheHours: number) {
  if (!apiFetchedAt) return false;
  return Date.now() - apiFetchedAt.getTime() <= itemCacheHours * 3600_000;
}

/** True when an offer (price/availability) may be displayed. */
export function offerFresh(offerFetchedAt: Date | null | undefined, offerCacheMinutes: number) {
  if (!offerFetchedAt) return false;
  return Date.now() - offerFetchedAt.getTime() <= offerCacheMinutes * 60_000;
}
