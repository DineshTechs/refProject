import "server-only";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { db } from "@/lib/db";
import { dominantColor, NEUTRAL_ACCENT } from "@/lib/color";
import { getSettings } from "@/lib/settings";

/**
 * Picks a product page's accent color from its main image on the server, so
 * new and existing products get one without anyone clicking. Runs only when
 * the "Auto-pick accent color" setting is on (default) and the product has no
 * color yet; a color set by hand is never replaced. Pure JS decoders keep the
 * server's thread count down (a native image library would start one thread
 * per CPU core on the 192-core host).
 */

/** Asks the store CDN for a small copy of the image: decoding is faster and the color is the same. */
export function smallImageUrl(url: string): string {
  // Amazon: ...images/I/abc._AC_SL1500_.jpg -> ...images/I/abc._SL160_.jpg
  if (/media-amazon\.com|ssl-images-amazon\.com/.test(url)) return url.replace(/\._[^/]*_\.(jpe?g|png)$/i, "._SL160_.$1").replace(/(\/I\/[^./]+)\.(jpe?g|png)$/i, "$1._SL160_.$2");
  // Flipkart: rukminim*.flixcart.com/image/832/832/... -> /image/128/128/...
  if (/flixcart\.com\/image\/\d+\/\d+\//.test(url)) return url.replace(/\/image\/\d+\/\d+\//, "/image/128/128/");
  return url;
}

/** RGBA pixels of a JPEG or PNG, sampled down to at most `size`×`size`. */
export function samplePixels(buf: Buffer, size = 64): Uint8Array | null {
  let img: { width: number; height: number; data: Uint8Array } | null = null;
  if (buf[0] === 0xff && buf[1] === 0xd8) img = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 64, maxResolutionInMP: 30 });
  else if (buf.subarray(1, 4).toString("ascii") === "PNG") img = PNG.sync.read(buf);
  if (!img || !img.width || !img.height) return null;
  const w = Math.min(size, img.width);
  const h = Math.min(size, img.height);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.floor((x + 0.5) * (img.width / w));
      const sy = Math.floor((y + 0.5) * (img.height / h));
      const si = (sy * img.width + sx) * 4;
      out.set(img.data.subarray(si, si + 4), (y * w + x) * 4);
    }
  }
  return out;
}

async function fetchImage(url: string): Promise<Buffer | null> {
  for (const u of [...new Set([smallImageUrl(url), url])]) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(10_000), headers: { accept: "image/jpeg,image/png;q=0.9,*/*;q=0.5" } });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length && buf.length < 6_000_000) return buf;
    } catch {
      // Try the full-size URL next.
    }
  }
  return null;
}

/** Sets the accent color for one product when it has none. Returns the color, or null when it was left alone. */
export async function autoAccent(productId: string, opts: { force?: boolean } = {}): Promise<string | null> {
  if (!opts.force && !(await getSettings("publishing")).autoAccentColor) return null;
  const p = await db.product.findUnique({
    where: { id: productId },
    select: { accentColor: true, images: { orderBy: [{ isPrimary: "desc" }, { position: "asc" }], take: 1, select: { url: true } } },
  });
  if (!p || p.accentColor || !p.images[0]?.url.startsWith("https://")) return null;
  const buf = await fetchImage(p.images[0].url);
  const pixels = buf ? samplePixels(buf) : null;
  // Marked as tried either way, so an image that cannot be read is not fetched again every hour.
  if (!pixels) {
    await db.product.update({ where: { id: productId }, data: { accentTriedAt: new Date() } });
    return null;
  }
  const color = dominantColor(pixels) ?? NEUTRAL_ACCENT;
  await db.product.update({ where: { id: productId }, data: { accentColor: color, accentTriedAt: new Date() } });
  return color;
}

/** Worker batch: products without a color that were never tried. */
export async function autoAccentBatch(limit = 100): Promise<number> {
  if (!(await getSettings("publishing")).autoAccentColor) return 0;
  const rows = await db.product.findMany({
    where: {
      status: { not: "ARCHIVED" },
      AND: [{ OR: [{ accentColor: null }, { accentColor: { isSet: false } }] }, { OR: [{ accentTriedAt: null }, { accentTriedAt: { isSet: false } }] }],
      images: { some: {} },
    },
    select: { id: true },
    take: limit,
  });
  let n = 0;
  for (const { id } of rows) {
    try {
      if (await autoAccent(id)) n++;
    } catch (e) {
      console.error(`[accent] ${id}`, e);
      await db.product.update({ where: { id }, data: { accentTriedAt: new Date() } }).catch(() => undefined);
    }
  }
  return n;
}
