import "server-only";
import { db } from "@/lib/db";
import { MISSING_FIELD_LABELS } from "@/lib/products/schema";
import { appButton, esc, type Keyboard } from "@/lib/telegram/api";

/** Messages about products, shared by the bot's menus and its import reports. */

export type Screen = { text: string; keyboard: Keyboard };

export const STATUS_ICON: Record<string, string> = { PUBLISHED: "🟢", DRAFT: "📝", REVIEW: "👀", ARCHIVED: "🗄" };

export const shorten = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export const MENU_ROW: Keyboard = [[{ text: "« Menu", callback_data: "menu" }]];

/** One product with its controls. `note` goes above it (what just happened). */
export async function productCard(id: string, base: string, note?: string): Promise<Screen> {
  const p = await db.product.findUnique({
    where: { id },
    include: { primaryCategory: { select: { name: true } }, _count: { select: { images: true } } },
  });
  if (!p) return { text: `${note ? `${note}\n\n` : ""}This product no longer exists.`, keyboard: MENU_ROW };
  const live = p.status === "PUBLISHED";
  // The Amazon API data is optional: products can be published without it.
  const missing = p.missingFields.filter((f) => f !== "amazonApiData").map((f) => MISSING_FIELD_LABELS[f] ?? f);
  const flag = (on: boolean, label: string) => `${on ? "✅ " : ""}${label}`;
  return {
    text: [
      ...(note ? [note, ""] : []),
      `<b>${esc(shorten(p.title, 200))}</b>`,
      `${STATUS_ICON[p.status] ?? ""} ${p.status.charAt(0)}${p.status.slice(1).toLowerCase()} · SEO ${p.seoScore ?? "not scored"}${p.seoScore == null ? "" : "/100"}`,
      `Category: ${p.primaryCategory ? esc(p.primaryCategory.name) : "none"} · ${p._count.images} image(s)`,
      ...(missing.length ? [`⚠️ Missing: ${esc(missing.join(", "))}`] : []),
      ...(live ? [`${base}/product/${p.slug}`] : []),
    ].join("\n"),
    keyboard: [
      [live ? { text: "⏸ Unpublish", callback_data: `st:d:${id}` } : { text: "🚀 Publish", callback_data: `st:p:${id}` }, { text: "🛠 Fix SEO", callback_data: `seo:${id}` }],
      [{ text: "✨ Rewrite with AI", callback_data: `ai:${id}` }, { text: "🗂 Category", callback_data: `ca:0:${id}` }],
      [
        { text: flag(p.isFeatured, "Featured"), callback_data: `fl:F:${id}` },
        { text: flag(p.isTrending, "Trending"), callback_data: `fl:T:${id}` },
        { text: flag(p.isRecommended, "Pick"), callback_data: `fl:R:${id}` },
      ],
      [...appButton(base, "✏️ Edit in app", `/admin/products/${id}`), { text: "🗑 Delete", callback_data: `del:${id}` }],
      ...MENU_ROW,
    ],
  };
}
