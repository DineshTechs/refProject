import crypto from "node:crypto";

/** How long after Telegram opened the mini app its sign-in data is accepted. */
export const INIT_DATA_TTL_MS = 15 * 60_000;

/**
 * Checks the signed data Telegram gives a mini app and returns the Telegram
 * user id, or null when it is forged, too old or has no user. Pure, for tests.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(initData: string, botToken: string, now = Date.now()): string | null {
  if (!botToken || !initData || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const check = [...params.entries()]
    .filter(([k]) => k !== "hash")
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = crypto.createHmac("sha256", secret).update(check).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;

  const age = now - Number(params.get("auth_date")) * 1000;
  // A minute of leeway for clocks that differ.
  if (!(age >= -60_000 && age <= INIT_DATA_TTL_MS)) return null;
  try {
    const id = (JSON.parse(params.get("user") ?? "null") as { id?: unknown } | null)?.id;
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
  } catch {
    return null;
  }
}

/** An admin page path to open after signing in; anything else becomes the quick controls. */
export function safeAdminPath(raw: string | null | undefined): string {
  return raw && raw.length <= 300 && /^\/admin(?:[/?][\w\-./?=&%]*)?$/.test(raw) && !raw.includes("..") ? raw : "/admin/quick";
}
