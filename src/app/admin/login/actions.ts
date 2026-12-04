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

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
  next: z.string().max(300).optional(),
});

export type LoginState = { error?: string };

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

  await db.admin.update({
    where: { id: admin.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await createSession(admin.id, { ip: info.ip, userAgent: info.userAgent });
  await audit({ adminId: admin.id, action: "auth.login", ip: info.ip });

  const target = next && next.startsWith("/admin") && !next.startsWith("//") ? next : "/admin";
  redirect(target);
}

export async function logout() {
  const admin = await getCurrentAdmin();
  await destroySession();
  if (admin) await audit({ adminId: admin.id, action: "auth.logout" });
  redirect("/admin/login");
}
