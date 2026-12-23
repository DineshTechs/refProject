import "server-only";
import { siteUrl } from "@/lib/env";
import { getSecret, getSettings } from "@/lib/settings";

/** Telegram Bot API client. The token is part of the URL, so requests are never logged. */

export class TelegramError extends Error {}

export type Button = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
export type Keyboard = Button[][];

export const botToken = () => getSecret("telegram", "botToken");

export async function callTelegram<T = unknown>(token: string, method: string, params: Record<string, unknown> = {}, file?: { field: string; data: Blob; name: string }): Promise<T> {
  let body: string | FormData = JSON.stringify(params);
  if (file) {
    // Uploads go as a form; params refer to the file as attach://<field>.
    body = new FormData();
    for (const [k, v] of Object.entries(params)) body.set(k, typeof v === "string" ? v : JSON.stringify(v));
    body.set(file.field, file.data, file.name);
  }
  let res: Response;
  try {
    res = await fetch(`${process.env.TELEGRAM_API_BASE || "https://api.telegram.org"}/bot${token}/${method}`, {
      method: "POST",
      ...(file ? {} : { headers: { "content-type": "application/json" } }),
      body,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    // The original error can contain the URL, and so the token.
    throw new TelegramError("Could not reach Telegram from this server.");
  }
  const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
  if (!data?.ok) throw new TelegramError(data?.description ?? `Telegram returned HTTP ${res.status}.`);
  return data.result as T;
}

/** Escapes text for parse_mode HTML. */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const messageParams = (text: string, keyboard?: Keyboard) => ({
  text,
  parse_mode: "HTML",
  link_preview_options: { is_disabled: true },
  ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
});

export async function sendMessage(chatId: number | string, text: string, keyboard?: Keyboard, extra: Record<string, unknown> = {}) {
  return callTelegram<{ message_id: number }>(await botToken(), "sendMessage", { chat_id: chatId, ...messageParams(text, keyboard), ...extra });
}

/** Replaces a message the bot sent. A message that already reads the same is not an error. */
export async function editMessage(chatId: number | string, messageId: number, text: string, keyboard?: Keyboard) {
  try {
    await callTelegram(await botToken(), "editMessageText", { chat_id: chatId, message_id: messageId, ...messageParams(text, keyboard) });
  } catch (e) {
    if (!/not modified/i.test((e as Error).message)) throw e;
  }
}

/** The site's public address (Website Settings first). Never taken from a request. */
export async function siteBase(): Promise<string> {
  const site = await getSettings("site");
  return (site.url || siteUrl()).replace(/\/+$/, "");
}

/** The mini app address that signs in and then opens an admin page. */
export const appUrl = (base: string, path = "/admin/quick") => `${base}/telegram?to=${encodeURIComponent(path)}`;

/** Button that opens an admin page in the mini app. Telegram accepts https addresses only. */
export function appButton(base: string, text: string, path?: string): Button[] {
  return base.startsWith("https://") ? [{ text, web_app: { url: appUrl(base, path) } }] : [];
}
