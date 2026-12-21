/**
 * Product accent colors. The accent only tints backgrounds, borders and
 * headings on the product page; buy buttons keep their fixed store colors.
 * Works in the browser and on the server (no dependencies).
 */

export const DEFAULT_ACCENT = "#3a4fb8";
/** Used for black, white and grey products: a calm slate instead of a loud color. */
export const NEUTRAL_ACCENT = "#475569";
const HEX = /^#[0-9a-f]{6}$/i;

export function normalizeHex(v: string | null | undefined): string | null {
  const s = (v ?? "").trim().toLowerCase();
  if (HEX.test(s)) return s;
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return null;
}

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function luminance([r, g, b]: Rgb): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(toRgb(a)), luminance(toRgb(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

export type AccentPalette = {
  /** The stored color, for dots and thin decorations. */
  base: string;
  /** Text-safe version: at least 4.5:1 on white (headings, links, icons). */
  ink: string;
  /** Very light background tint (hero band). */
  soft: string;
  /** Slightly stronger tint (chips, table headers). */
  tint: string;
  /** Border color. */
  border: string;
};

/** Builds readable page colors from a product color. Bright or pale colors are darkened for text. */
export function accentPalette(color: string | null | undefined): AccentPalette {
  const hex = normalizeHex(color) ?? DEFAULT_ACCENT;
  const rgb = toRgb(hex);
  const white: Rgb = [255, 255, 255];
  const black: Rgb = [17, 17, 17];
  let ink = hex;
  for (let t = 0.1; contrast(ink, "#ffffff") < 4.5 && t <= 0.9; t += 0.1) ink = toHex(mix(rgb, black, t));
  return {
    base: hex,
    ink,
    soft: toHex(mix(rgb, white, 0.93)),
    tint: toHex(mix(rgb, white, 0.85)),
    border: toHex(mix(rgb, white, 0.7)),
  };
}

/**
 * Picks a product's main color from raw RGBA pixels (e.g. a canvas downscaled
 * to ~64×64). White/near-white backgrounds, black and grey pixels are skipped;
 * the most common saturated hue wins. Returns null for a black, white or grey
 * product, so the caller can keep the default accent.
 */
export function dominantColor(data: ArrayLike<number>): string | null {
  const buckets = new Map<number, { w: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 200) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const light = (max + min) / 2 / 255;
    const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
    if (light > 0.92 || light < 0.08 || sat < 0.25) continue;
    let h = 0;
    if (max === r) h = ((g - b) / (max - min)) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
    const bucket = Math.floor((((h * 60) % 360) + 360) % 360 / 20);
    const w = sat * (1 - Math.abs(light - 0.5));
    const cur = buckets.get(bucket) ?? { w: 0, r: 0, g: 0, b: 0 };
    cur.w += w;
    cur.r += r * w;
    cur.g += g * w;
    cur.b += b * w;
    buckets.set(bucket, cur);
  }
  const pixels = data.length / 4;
  let best: { w: number; r: number; g: number; b: number } | null = null;
  let total = 0;
  for (const v of buckets.values()) {
    total += v.w;
    if (!best || v.w > best.w) best = v;
  }
  // Ignore tiny colored details (a logo on a black phone).
  if (!best || total < pixels * 0.03) return null;
  return toHex([best.r / best.w, best.g / best.w, best.b / best.w]);
}
