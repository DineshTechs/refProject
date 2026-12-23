import "server-only";
import { hmac } from "@/lib/crypto";
import { getSettings, saveSettings, setSecret, type Settings } from "@/lib/settings";
import { appUrl, botToken, callTelegram, siteBase, TelegramError } from "@/lib/telegram/api";

export const BOT_COMMANDS = [
  { command: "menu", description: "All controls" },
  { command: "app", description: "Open the mini app" },
  { command: "add", description: "Add a product from a link" },
  { command: "find", description: "Find products to import" },
  { command: "products", description: "List or search products" },
  { command: "seo", description: "SEO health and fixes" },
  { command: "stats", description: "Clicks, visits and top products" },
  { command: "imports", description: "Recent imports" },
  { command: "help", description: "How to use this bot" },
];

/** Secret Telegram sends with every update, so nobody else can call the webhook. Changes with the bot. */
export const webhookSecret = (token: string) => hmac(`telegram-webhook:${token}`);

type MenuButton = Settings<"telegram">["menuButton"];

/** Sets the button next to the message box, for everyone who uses the bot. */
async function applyMenuButton(token: string, button: MenuButton, base: string) {
  await callTelegram(token, "setChatMenuButton", {
    menu_button: button === "app" ? { type: "web_app", text: "Open app", web_app: { url: appUrl(base) } } : { type: "commands" },
  });
}

export async function setMenuButton(menuButton: MenuButton) {
  await applyMenuButton(await botToken(), menuButton, await siteBase());
  await saveSettings("telegram", { ...(await getSettings("telegram")), menuButton });
}

/** Points the bot at this site: webhook, command list and the mini app button. Saves the bot when all of it worked. */
export async function connectBot(token: string): Promise<string> {
  const base = await siteBase();
  if (!base.startsWith("https://")) throw new TelegramError("Telegram needs an https:// website address. Set it in Website Settings > General.");
  const me = await callTelegram<{ username: string }>(token, "getMe");
  await callTelegram(token, "setWebhook", {
    url: `${base}/api/telegram/webhook`,
    secret_token: webhookSecret(token),
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
    max_connections: 5,
  });
  await callTelegram(token, "setMyCommands", { commands: BOT_COMMANDS });
  const settings = await getSettings("telegram");
  await applyMenuButton(token, settings.menuButton, base);
  await setSecret("telegram", "botToken", token);
  await saveSettings("telegram", { ...settings, botUsername: me.username });
  return me.username;
}

/** Stops the bot and forgets its token. */
export async function disconnectBot() {
  const token = await botToken();
  // The bot may already be deleted in BotFather; forget it here all the same.
  if (token) await callTelegram(token, "deleteWebhook", { drop_pending_updates: true }).catch(() => undefined);
  await setSecret("telegram", "botToken", "");
  await saveSettings("telegram", { ...(await getSettings("telegram")), botUsername: "" });
}

/** Whether Telegram can deliver messages to this site right now. */
export async function botStatus(): Promise<{ ok: boolean; message: string }> {
  const token = await botToken();
  if (!token) return { ok: false, message: "No bot is connected." };
  try {
    const info = await callTelegram<{ url: string; pending_update_count: number; last_error_date?: number; last_error_message?: string }>(token, "getWebhookInfo");
    const expected = `${await siteBase()}/api/telegram/webhook`;
    if (info.url !== expected) return { ok: false, message: "The bot is not pointed at this site. Save the token again to reconnect it." };
    const recent = info.last_error_date && Date.now() / 1000 - info.last_error_date < 3600;
    if (recent && info.pending_update_count) return { ok: false, message: `Telegram can't reach the site: ${info.last_error_message}` };
    return { ok: true, message: `Working. ${info.pending_update_count} message(s) waiting.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export const BOT_NAME_MAX = 64;

/** The name people see on the bot (not its @username). Empty when Telegram can't be reached. */
export async function botName(): Promise<string> {
  return callTelegram<{ name: string }>(await botToken(), "getMyName")
    .then((r) => r.name)
    .catch(() => "");
}

export async function setBotName(name: string) {
  await callTelegram(await botToken(), "setMyName", { name });
}

/** Sets the bot's profile picture. Telegram takes a new JPG upload only. */
export async function setBotPhoto(jpg: Blob) {
  await callTelegram(await botToken(), "setMyProfilePhoto", { photo: { type: "static", photo: "attach://picture" } }, { field: "picture", data: jpg, name: "picture.jpg" });
}
