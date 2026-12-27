"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { getSettings, saveSettings, settingSchemas } from "@/lib/settings";
import { sendSummaryTo } from "@/lib/telegram/daily-summary";
import { istDay, nextSummaryAt, timeLabel } from "@/lib/telegram/summary-time";
import { BOT_NAME_MAX, botStatus, connectBot, disconnectBot, setBotName, setBotPhoto, setMenuButton } from "@/lib/telegram/setup";

type Result = { ok: boolean; message: string };

// Owner only: whoever sets the bot token can sign in as any admin connected to the bot.
const requireOwner = () => requireAdmin(["OWNER"]);

export async function connectBotAction(raw: string): Promise<Result> {
  const owner = await requireOwner();
  const token = String(raw ?? "").trim();
  if (!/^\d{5,20}:[\w-]{30,80}$/.test(token)) return { ok: false, message: "That doesn't look like a bot token. BotFather's token looks like 123456789:ABCdef…" };
  try {
    const username = await connectBot(token);
    await audit({ adminId: owner.id, action: "telegram.bot_connected", entityType: "Settings", entityId: "telegram", details: { username } });
    revalidatePath("/admin/settings/telegram");
    return { ok: true, message: `Connected to @${username}.` };
  } catch (e) {
    const message = (e as Error).message;
    return { ok: false, message: /unauthorized|not found/i.test(message) ? "Telegram does not know this token. Copy it again from BotFather." : message };
  }
}

export async function disconnectBotAction(): Promise<Result> {
  const owner = await requireOwner();
  await disconnectBot();
  await audit({ adminId: owner.id, action: "telegram.bot_disconnected", entityType: "Settings", entityId: "telegram" });
  revalidatePath("/admin/settings/telegram");
  return { ok: true, message: "The bot is disconnected." };
}

export async function botStatusAction(): Promise<Result> {
  await requireOwner();
  return botStatus();
}

/** Telegram limits how often a bot's profile can change, and says how many seconds to wait. */
function profileError(e: unknown): Result {
  const message = (e as Error).message;
  const seconds = Number(message.match(/retry after (\d+)/i)?.[1]);
  if (!seconds) return { ok: false, message };
  const wait = seconds < 3600 ? `${Math.ceil(seconds / 60)} minute(s)` : `${Math.ceil(seconds / 3600)} hour(s)`;
  return { ok: false, message: `Telegram limits how often this can change. Try again in ${wait}.` };
}

export async function setBotNameAction(raw: string): Promise<Result> {
  const owner = await requireOwner();
  const name = String(raw ?? "").trim();
  if (!name || name.length > BOT_NAME_MAX) return { ok: false, message: `Enter a name of 1 to ${BOT_NAME_MAX} characters.` };
  try {
    await setBotName(name);
  } catch (e) {
    return profileError(e);
  }
  await audit({ adminId: owner.id, action: "telegram.bot_name", entityType: "Settings", entityId: "telegram", details: { name } });
  revalidatePath("/admin/settings/telegram");
  return { ok: true, message: `The bot is now called ${name}.` };
}

/** Takes the favicon already turned into a JPG by the browser. */
export async function setBotPhotoAction(fd: FormData): Promise<Result> {
  const owner = await requireOwner();
  const file = fd.get("picture");
  if (!(file instanceof Blob) || file.size > 900_000) return { ok: false, message: "The picture could not be read." };
  const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return { ok: false, message: "The picture is not a JPG." };
  try {
    await setBotPhoto(file);
  } catch (e) {
    return profileError(e);
  }
  await audit({ adminId: owner.id, action: "telegram.bot_photo", entityType: "Settings", entityId: "telegram" });
  return { ok: true, message: "The bot's profile picture is updated. Telegram can take a few minutes to show it." };
}

export async function setMenuButtonAction(button: "app" | "commands"): Promise<Result> {
  const owner = await requireOwner();
  if (button !== "app" && button !== "commands") return { ok: false, message: "Unknown choice." };
  try {
    await setMenuButton(button);
  } catch (e) {
    return profileError(e);
  }
  await audit({ adminId: owner.id, action: "telegram.menu_button", entityType: "Settings", entityId: "telegram", details: { button } });
  revalidatePath("/admin/settings/telegram");
  return { ok: true, message: `The bot now shows the ${button === "app" ? "Open app" : "Menu"} button. Reopen the chat if you still see the old one.` };
}

export async function saveSummaryAction(raw: { enabled: boolean; time: string; to: "owner" | "everyone" }): Promise<Result> {
  const owner = await requireOwner();
  const now = new Date();
  const parsed = settingSchemas.telegram.shape.summary.safeParse({ enabled: raw?.enabled, time: raw?.time, to: raw?.to, since: now.toISOString() });
  if (!parsed.success) return { ok: false, message: "Choose a time of day." };
  const summary = parsed.data;
  await saveSettings("telegram", { ...(await getSettings("telegram")), summary });
  await audit({ adminId: owner.id, action: "telegram.summary", entityType: "Settings", entityId: "telegram", details: { enabled: summary.enabled, time: summary.time, to: summary.to } });
  revalidatePath("/admin/settings/telegram");
  if (!summary.enabled) return { ok: true, message: "The daily summary is off." };
  const today = istDay(nextSummaryAt(summary.time, now)) === istDay(now);
  return { ok: true, message: `Saved. The next summary comes ${today ? "today" : "tomorrow"} at ${timeLabel(summary.time)}.` };
}

/** Sends the summary of the last 24 hours to the owner who asks, without changing the schedule. */
export async function sendSummaryNowAction(): Promise<Result> {
  const owner = await requireOwner();
  try {
    const sent = await sendSummaryTo(owner.id);
    return sent ? { ok: true, message: "Sent. Look in your Telegram chat with the bot." } : { ok: false, message: "Connect your own Telegram first: My Account > Connect Telegram." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
