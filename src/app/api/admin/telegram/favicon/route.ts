import { adminRoute, apiError } from "@/lib/api";
import { getSettings } from "@/lib/settings";

const MAX_BYTES = 4_000_000;

/**
 * GET /api/admin/telegram/favicon — the Favicon URL image from Website
 * Settings through this site, so the owner's browser can read its pixels and
 * turn it into the bot's profile picture. Sent as a plain file with its type
 * in a header: an SVG must not open as a page of this site.
 */
export const GET = adminRoute(async (_req, _ctx, admin) => {
  if (admin.role !== "OWNER") return apiError("Forbidden", 403);
  const { faviconUrl } = await getSettings("site");
  if (!faviconUrl.startsWith("https://")) return apiError("No favicon is set in Website Settings.", 404);
  const res = await fetch(faviconUrl, { signal: AbortSignal.timeout(10_000), redirect: "follow", cache: "no-store" }).catch(() => null);
  const type = res?.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res?.ok || !type.startsWith("image/")) return apiError("The favicon could not be loaded.", 502);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) return apiError("The favicon file is too large.", 413);
  return new Response(buf, { headers: { "content-type": "application/octet-stream", "x-image-type": type, "content-disposition": "attachment", "cache-control": "no-store" } });
});
