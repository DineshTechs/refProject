"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { botStatus, connectBot, disconnectBot } from "@/lib/telegram/setup";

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
