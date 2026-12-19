"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { randomToken } from "@/lib/crypto";
import { createSession, destroySession, getCurrentAdmin } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import {
  currentChallenge,
  emailOtpEnabled,
  endChallenge,
  resendChallengeCode,
  startChallenge,
} from "@/lib/auth/login-challenge";
import { maskEmail, OTP_MAX_ATTEMPTS, OTP_MAX_SENDS, OTP_RESEND_COOLDOWN_MS, otpMatches } from "@/lib/auth/otp-code";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
  next: z.string().max(300).optional(),
});

export type LoginState = {
  error?: string;
  /** Set once the password is right and a code was emailed: the form shows the code step. */
  otp?: { sentTo: string; notice?: string };
};

function safeNext(next: string | null | undefined) {
  return next && next.startsWith("/admin") && !next.startsWith("//") ? next : "/admin";
}

// A real argon2id hash used to equalise timing when the email is unknown.
let dummyHash: Promise<string> | null = null;
function getDummyHash() {
  dummyHash ??= hashPassword(randomToken());
  return dummyHash;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") || undefined,
  });
  if (!parsed.success) return { error: "Enter a valid email and password." };
  const { email, password, next } = parsed.data;
  const info = await requestInfo();

  const ipLimit = await rateLimit(`login:ip:${info.ip ?? "unknown"}`, 20, 15 * 60);
  const emailLimit = await rateLimit(`login:email:${email}`, 8, 15 * 60);
  if (!ipLimit.ok || !emailLimit.ok) {
    return { error: "Too many sign-in attempts. Try again in 15 minutes." };
  }

  const admin = await db.admin.findUnique({ where: { email } });
  if (!admin || !admin.isActive) {
    await verifyPassword(await getDummyHash(), password);
    await audit({ action: "auth.login_failed", details: { email }, ip: info.ip });
    return { error: "Incorrect email or password." };
  }
  if (admin.lockedUntil && admin.lockedUntil > new Date()) {
    return { error: "This account is temporarily locked after failed attempts. Try again later." };
  }

  const ok = await verifyPassword(admin.passwordHash, password);
  if (!ok) {
    const failed = admin.failedLogins + 1;
    await db.admin.update({
      where: { id: admin.id },
      data: {
        failedLogins: failed,
        lockedUntil: failed >= 5 ? new Date(Date.now() + 15 * 60_000) : null,
      },
    });
    await audit({ adminId: admin.id, action: "auth.login_failed", ip: info.ip });
    return { error: "Incorrect email or password." };
  }

  await db.admin.update({ where: { id: admin.id }, data: { failedLogins: 0, lockedUntil: null } });

  if (await emailOtpEnabled()) {
    try {
      await startChallenge(admin, { ip: info.ip, nextPath: safeNext(next) });
    } catch (e) {
      console.error("[login] could not email sign-in code", e);
      await audit({ adminId: admin.id, action: "auth.otp_send_failed", ip: info.ip });
      return { error: "Couldn't email your sign-in code. Check SMTP settings, or set ADMIN_EMAIL_OTP=\"off\" in .env and restart." };
    }
    await audit({ adminId: admin.id, action: "auth.otp_sent", ip: info.ip });
    return { otp: { sentTo: maskEmail(admin.email) } };
  }

  return finishLogin(admin.id, info, safeNext(next));
}

async function finishLogin(adminId: string, info: { ip: string | null; userAgent: string | null }, target: string): Promise<never> {
  await db.admin.update({ where: { id: adminId }, data: { lastLoginAt: new Date() } });
  await createSession(adminId, { ip: info.ip, userAgent: info.userAgent });
  await audit({ adminId, action: "auth.login", ip: info.ip });
  redirect(target);
}

const STARTOVER = "Your sign-in code expired. Enter your password again.";

/** Second step: checks the emailed code and signs in. */
export async function verifyOtp(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const info = await requestInfo();
  const challenge = await currentChallenge();
  if (!challenge) return { error: STARTOVER };
  const sentTo = maskEmail(challenge.admin.email);

  const ipLimit = await rateLimit(`otp:ip:${info.ip ?? "unknown"}`, 30, 15 * 60);
  if (!ipLimit.ok) return { error: "Too many attempts. Try again in 15 minutes.", otp: { sentTo } };

  const code = String(formData.get("code") ?? "").slice(0, 20);
  if (!otpMatches(env().SESSION_SECRET, challenge.id, code, challenge.codeHash)) {
    const attempts = challenge.attempts + 1;
    await audit({ adminId: challenge.adminId, action: "auth.otp_failed", ip: info.ip });
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await endChallenge(challenge.id);
      return { error: "Too many wrong codes. Enter your password again." };
    }
    await db.loginChallenge.update({ where: { id: challenge.id }, data: { attempts } });
    const left = OTP_MAX_ATTEMPTS - attempts;
    return { error: `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.`, otp: { sentTo } };
  }

  await endChallenge(challenge.id);
  return finishLogin(challenge.adminId, info, safeNext(challenge.nextPath));
}

/** Emails a new code for the pending sign-in. */
export async function resendOtp(): Promise<LoginState> {
  const info = await requestInfo();
  const challenge = await currentChallenge();
  if (!challenge) return { error: STARTOVER };
  const sentTo = maskEmail(challenge.admin.email);
  const wait = challenge.lastSentAt.getTime() + OTP_RESEND_COOLDOWN_MS - Date.now();
  if (wait > 0) {
    return { otp: { sentTo, notice: `Wait ${Math.ceil(wait / 1000)} seconds before asking for another code.` } };
  }
  if (challenge.sends >= OTP_MAX_SENDS) {
    await endChallenge(challenge.id);
    return { error: "Too many codes requested. Enter your password again." };
  }
  try {
    await resendChallengeCode(challenge);
  } catch (e) {
    console.error("[login] could not resend sign-in code", e);
    return { error: "Couldn't email a new code. Try again shortly.", otp: { sentTo } };
  }
  await audit({ adminId: challenge.adminId, action: "auth.otp_sent", ip: info.ip });
  return { otp: { sentTo, notice: "A new code is on its way. Earlier codes no longer work." } };
}

/** Leaves the code step and goes back to the password form. */
export async function cancelOtp(): Promise<LoginState> {
  const challenge = await currentChallenge();
  await endChallenge(challenge?.id);
  return {};
}

export async function logout() {
  const admin = await getCurrentAdmin();
  await destroySession();
  if (admin) await audit({ adminId: admin.id, action: "auth.logout" });
  redirect("/admin/login");
}
