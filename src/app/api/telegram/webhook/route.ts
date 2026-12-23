import { after } from "next/server";
import { apiError, json, readJson } from "@/lib/api";
import { safeEqual } from "@/lib/crypto";
import { botToken } from "@/lib/telegram/api";
import { handleUpdate, type TgUpdate } from "@/lib/telegram/bot";
import { webhookSecret } from "@/lib/telegram/setup";

/**
 * POST /api/telegram/webhook — updates from Telegram, proven by the secret set
 * in setWebhook. Answers at once and works afterwards, so Telegram never waits
 * for an import and never sends the same update again because of one.
 */
export async function POST(req: Request) {
  const token = await botToken();
  if (!token || !safeEqual(req.headers.get("x-telegram-bot-api-secret-token") ?? "", webhookSecret(token))) return apiError("Unauthorized", 401);
  const update = await readJson<TgUpdate>(req).catch(() => null);
  if (typeof update?.update_id === "number") after(() => handleUpdate(update));
  return json({ ok: true });
}
