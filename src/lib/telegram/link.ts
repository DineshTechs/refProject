import "server-only";
import { audit } from "@/lib/audit";
import { effectivePermissions, type Permission, type Role } from "@/lib/auth/permissions";
import { randomToken, sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";

/** Which admin a Telegram account acts as. */

export const LINK_CODE_TTL_MS = 10 * 60_000;

export type BotAdmin = { id: string; name: string; role: Role; permissions: Permission[] };

/** Makes the one-time code for the t.me link that connects a Telegram account to this admin. */
export async function createLinkCode(adminId: string): Promise<string> {
  const code = randomToken(24);
  await db.admin.update({
    where: { id: adminId },
    data: { telegramCodeHash: sha256(code), telegramCodeExpiresAt: new Date(Date.now() + LINK_CODE_TTL_MS) },
  });
  return code;
}

/** Connects a Telegram account with a code from My Account. The code works once. */
export async function redeemLinkCode(code: string, telegramId: string, telegramName: string): Promise<BotAdmin | null> {
  if (!/^[\w-]{32}$/.test(code)) return null;
  const telegramCodeHash = sha256(code);
  const admin = await db.admin.findFirst({ where: { telegramCodeHash, telegramCodeExpiresAt: { gt: new Date() }, isActive: true } });
  if (!admin) return null;
  // A Telegram account acts as one admin only.
  await db.admin.updateMany({ where: { telegramId, id: { not: admin.id } }, data: { telegramId: null, telegramName: null } });
  const { count } = await db.admin.updateMany({
    where: { id: admin.id, telegramCodeHash },
    data: { telegramId, telegramName: telegramName.slice(0, 100), telegramCodeHash: null, telegramCodeExpiresAt: null },
  });
  if (!count) return null;
  await audit({ adminId: admin.id, action: "telegram.link", entityType: "Admin", entityId: admin.id, details: { telegramName } });
  return adminForTelegram(telegramId);
}

/** The active admin linked to a Telegram account, with their current permissions. */
export async function adminForTelegram(telegramId: string): Promise<BotAdmin | null> {
  if (!telegramId) return null;
  const a = await db.admin.findFirst({ where: { telegramId, isActive: true } });
  return a ? { id: a.id, name: a.name, role: a.role, permissions: effectivePermissions(a.role, a.permissions) } : null;
}

export async function unlinkTelegram(adminId: string) {
  await db.admin.update({
    where: { id: adminId },
    data: { telegramId: null, telegramName: null, telegramCodeHash: null, telegramCodeExpiresAt: null },
  });
  await audit({ adminId, action: "telegram.unlink", entityType: "Admin", entityId: adminId });
}
