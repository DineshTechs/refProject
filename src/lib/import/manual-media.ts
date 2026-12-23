import "server-only";
import { db } from "@/lib/db";
import type { ManualDetails } from "@/lib/import/pipeline";

/** Adds manual/scraped images and specs to a product that has none yet. */
export async function applyManualMedia(productId: string, manual: ManualDetails | undefined) {
  if (!manual) return;
  const images = [...new Set([...(manual.images ?? []), ...(manual.imageUrl ? [manual.imageUrl] : [])])].filter((u) => u.startsWith("https://"));
  if (images.length && !(await db.productImage.count({ where: { productId } }))) {
    await db.productImage.createMany({
      data: images.slice(0, 10).map((url, i) => ({
        productId,
        url,
        alt: manual.imageAlt || manual.title || null,
        source: "MANUAL_URL" as const,
        position: i,
        isPrimary: i === 0,
      })),
    });
  }
  const specs = (manual.specs ?? []).filter((s) => s.name.trim() && s.value.trim());
  if (specs.length && !(await db.productSpecification.count({ where: { productId } }))) {
    const seen = new Set<string>();
    await db.productSpecification.createMany({
      data: specs
        .filter((s) => !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()))
        .slice(0, 40)
        .map((s, i) => ({ productId, name: s.name.trim(), value: s.value.trim(), source: "MANUAL" as const, verified: false, position: i })),
    });
  }
}
