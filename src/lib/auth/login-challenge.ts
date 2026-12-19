import "server-only";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { randomToken, sha256 } from "@/lib/crypto";
import { sendEmail, smtpCanSend } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { generateOtp, hashOtp, OTP_TTL_MS } from "@/lib/auth/otp-code";

export const CHALLENGE_COOKIE = process.env.NODE_ENV === "production" ? "__Host-admin_2fa" : "admin_2fa";

/** Email codes are required when not switched off in .env and SMTP can send. */
export async function emailOtpEnabled(): Promise<boolean> {
  if (env().ADMIN_EMAIL_OTP === "off") return false;
  return smtpCanSend();
}

async function sendCode(email: string, code: string) {
  const site = await getSettings("site");
  const minutes = Math.round(OTP_TTL_MS / 60_000);
  await sendEmail(
    email,
    `${code} is your ${site.name} sign-in code`,
    `Your ${site.name} admin sign-in code is: ${code}\n\n` +
      `It expires in ${minutes} minutes. If you did not just try to sign in, someone knows your password: change it now.`,
  );
}

/** Creates a challenge, emails the code and sets the 2FA cookie. Throws if the email can't be sent. */
export async function startChallenge(
  admin: { id: string; email: string },
  meta: { ip: string | null; nextPath?: string },
) {
  // One pending sign-in per admin at a time.
  await db.loginChallenge.deleteMany({ where: { adminId: admin.id } });
  const token = randomToken(32);
  const code = generateOtp();
  const challenge = await db.loginChallenge.create({
    data: {
      tokenHash: sha256(token),
      adminId: admin.id,
      codeHash: "pending",
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      nextPath: meta.nextPath ?? null,
      ipAddress: meta.ip,
    },
  });
  await db.loginChallenge.update({
    where: { id: challenge.id },
    data: { codeHash: hashOtp(env().SESSION_SECRET, challenge.id, code) },
  });
  try {
    await sendCode(admin.email, code);
  } catch (err) {
    await db.loginChallenge.delete({ where: { id: challenge.id } }).catch(() => undefined);
    throw err;
  }
  const jar = await cookies();
  jar.set(CHALLENGE_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    expires: challenge.expiresAt,
  });
}

/** The pending challenge for this browser (with its admin), or null when missing or expired. */
export async function currentChallenge() {
  const jar = await cookies();
  const token = jar.get(CHALLENGE_COOKIE)?.value;
  if (!token || token.length > 128) return null;
  const challenge = await db.loginChallenge.findUnique({
    where: { tokenHash: sha256(token) },
    include: { admin: true },
  });
  if (!challenge) return null;
  if (challenge.expiresAt < new Date() || !challenge.admin.isActive) {
    await db.loginChallenge.delete({ where: { id: challenge.id } }).catch(() => undefined);
    return null;
  }
  return challenge;
}

/** Emails a fresh code for an existing challenge and restarts its timer and attempt count. */
export async function resendChallengeCode(challenge: { id: string; sends: number; admin: { email: string } }) {
  const code = generateOtp();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  await db.loginChallenge.update({
    where: { id: challenge.id },
    data: {
      codeHash: hashOtp(env().SESSION_SECRET, challenge.id, code),
      attempts: 0,
      sends: challenge.sends + 1,
      lastSentAt: new Date(),
      expiresAt,
    },
  });
  await sendCode(challenge.admin.email, code);
  const jar = await cookies();
  const token = jar.get(CHALLENGE_COOKIE)?.value;
  if (token) {
    jar.set(CHALLENGE_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: expiresAt,
    });
  }
}

export async function endChallenge(id?: string) {
  if (id) await db.loginChallenge.deleteMany({ where: { id } });
  const jar = await cookies();
  jar.delete(CHALLENGE_COOKIE);
}

export async function purgeExpiredChallenges() {
  await db.loginChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
