import "server-only";
import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/crypto";
import { hashPassword } from "@/lib/auth/password";
import { sendEmail } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { siteUrl } from "@/lib/env";

export const RESET_TTL_MS = 30 * 60_000;

/** The site's configured address. Never taken from the request, so a forged Host header can't redirect the link. */
async function baseUrl() {
  const site = await getSettings("site");
  return (site.url || siteUrl()).replace(/\/+$/, "");
}

/** Creates a reset link for the admin and emails it. Earlier links stop working. */
export async function sendResetLink(admin: { id: string; email: string }, ip: string | null) {
  await db.passwordReset.deleteMany({ where: { adminId: admin.id } });
  const token = randomToken(32);
  const reset = await db.passwordReset.create({
    data: { tokenHash: sha256(token), adminId: admin.id, expiresAt: new Date(Date.now() + RESET_TTL_MS), ipAddress: ip },
  });
  const site = await getSettings("site");
  const link = `${await baseUrl()}/admin/reset-password?token=${encodeURIComponent(token)}`;
  try {
    await sendEmail(
      admin.email,
      `Reset your ${site.name} admin password`,
      `Someone (hopefully you) asked to reset the password for this ${site.name} admin account.\n\n` +
        `Open this link within 30 minutes to choose a new password:\n${link}\n\n` +
        `If you didn't ask for this, ignore this email; your password stays the same.`,
    );
  } catch (err) {
    await db.passwordReset.delete({ where: { id: reset.id } }).catch(() => undefined);
    throw err;
  }
}

/** The valid reset for a token, or null. */
export async function findReset(token: string) {
  if (!token || token.length > 128) return null;
  const reset = await db.passwordReset.findUnique({ where: { tokenHash: sha256(token) }, include: { admin: true } });
  if (!reset) return null;
  if (reset.expiresAt < new Date() || !reset.admin.isActive) {
    await db.passwordReset.delete({ where: { id: reset.id } }).catch(() => undefined);
    return null;
  }
  return reset;
}

/**
 * Sets a new password and ends every way into the account made with the old one:
 * all sessions (optionally keeping one), the linked Telegram account, pending sign-in codes, reset links and the lockout.
 */
export async function setPasswordAndRevoke(
  admin: { id: string; email: string },
  newPassword: string,
  keepSessionId?: string,
) {
  await db.admin.update({
    where: { id: admin.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      failedLogins: 0,
      lockedUntil: null,
      telegramId: null,
      telegramName: null,
      telegramCodeHash: null,
    },
  });
  await db.session.deleteMany({
    where: keepSessionId ? { adminId: admin.id, id: { not: keepSessionId } } : { adminId: admin.id },
  });
  await db.loginChallenge.deleteMany({ where: { adminId: admin.id } });
  await db.passwordReset.deleteMany({ where: { adminId: admin.id } });
  await db.rateLimitBucket.deleteMany({ where: { key: `login:email:${admin.email}` } });
}

/** Tells the admin their password changed, so an unexpected change gets noticed. Never throws. */
export async function notifyPasswordChanged(email: string, ip: string | null) {
  try {
    const site = await getSettings("site");
    await sendEmail(
      email,
      `Your ${site.name} admin password was changed`,
      `The password for your ${site.name} admin account was just changed${ip ? ` (from IP ${ip})` : ""}, ` +
        `and every other signed-in device was signed out. A linked Telegram account was disconnected.\n\n` +
        `If this wasn't you, use "Forgot password?" on ${await baseUrl()}/admin/login right away and tell the site owner.`,
    );
  } catch (e) {
    console.error("[auth] could not send password-changed email", e);
  }
}

export async function purgeExpiredResets() {
  await db.passwordReset.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
