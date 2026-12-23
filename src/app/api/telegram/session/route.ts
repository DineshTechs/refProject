import { z } from "zod";
import { apiError, json, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { createSession, getCurrentAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";
import { botToken } from "@/lib/telegram/api";
import { safeAdminPath, verifyInitData } from "@/lib/telegram/init-data";
import { adminForTelegram } from "@/lib/telegram/link";
import { canOpenPath } from "@/lib/auth/permissions";

const schema = z.object({ initData: z.string().min(1).max(8192), to: z.string().max(300).optional() });

/** POST /api/telegram/session — signs in the admin linked to the Telegram account that opened the mini app. */
export async function POST(req: Request) {
  // JSON only: another website can't send it without the browser asking this one first.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return apiError("Unsupported request", 415);
  const parsed = schema.safeParse(await readJson(req, 16_000).catch(() => null));
  if (!parsed.success) return apiError("Invalid request");
  const telegramId = verifyInitData(parsed.data.initData, await botToken());
  if (!telegramId) return apiError("This sign-in has expired. Close the app and open it again from the bot.", 401);
  if (!(await rateLimit(`telegram:session:${telegramId}`, 20, 60)).ok) return apiError("Too many tries. Wait a minute.", 429);

  const linked = await adminForTelegram(telegramId);
  if (!linked) return apiError("This Telegram account is not connected to an admin account yet.", 403);
  // Reopening the app keeps the session it already has.
  if ((await getCurrentAdmin())?.id !== linked.id) {
    const info = await requestInfo();
    await createSession(linked.id, { ip: info.ip, userAgent: info.userAgent });
    await db.admin.update({ where: { id: linked.id }, data: { lastLoginAt: new Date() } });
    await audit({ adminId: linked.id, action: "auth.telegram_login", ip: info.ip });
  }
  const to = safeAdminPath(parsed.data.to);
  return json({ to: canOpenPath(linked, to) ? to : "/admin" });
}
