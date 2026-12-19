"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { passwordPolicyError, verifyPassword } from "@/lib/auth/password";
import { notifyPasswordChanged, setPasswordAndRevoke } from "@/lib/auth/password-reset";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";

export type PasswordState = { ok?: boolean; error?: string };
export type AccountResult = { ok: true } | { ok: false; error: string };

/** Changes your own password (needs the current one) and signs out your other devices. */
export async function changePassword(_prev: PasswordState, fd: FormData): Promise<PasswordState> {
  const me = await requireAdmin();
  const info = await requestInfo();
  const limit = await rateLimit(`password-change:${me.id}`, 5, 15 * 60);
  if (!limit.ok) return { error: "Too many attempts. Try again in 15 minutes." };

  const current = String(fd.get("current") ?? "").slice(0, 200);
  const password = String(fd.get("password") ?? "").slice(0, 200);
  const confirm = String(fd.get("confirm") ?? "").slice(0, 200);

  const admin = await db.admin.findUnique({ where: { id: me.id } });
  if (!admin || !(await verifyPassword(admin.passwordHash, current))) {
    await audit({ adminId: me.id, action: "auth.password_change_failed", ip: info.ip });
    return { error: "Your current password is not right." };
  }
  if (password !== confirm) return { error: "The two new passwords don't match." };
  if (password === current) return { error: "Choose a password different from the current one." };
  const policy = passwordPolicyError(password);
  if (policy) return { error: policy };

  await setPasswordAndRevoke(admin, password, me.sessionId);
  await audit({ adminId: me.id, action: "auth.password_changed", ip: info.ip });
  await notifyPasswordChanged(admin.email, info.ip);
  revalidatePath("/admin/account");
  return { ok: true };
}

/** Signs out every device except this one. */
export async function signOutOtherDevices(): Promise<AccountResult> {
  const me = await requireAdmin();
  const { count } = await db.session.deleteMany({ where: { adminId: me.id, id: { not: me.sessionId } } });
  await audit({ adminId: me.id, action: "auth.sessions_revoked", details: { count } });
  revalidatePath("/admin/account");
  return { ok: true };
}

/** Signs out one of your other devices. */
export async function signOutDevice(sessionId: string): Promise<AccountResult> {
  const me = await requireAdmin();
  if (typeof sessionId !== "string" || sessionId === me.sessionId) {
    return { ok: false, error: "Use Sign out at the top to sign out this device." };
  }
  await db.session.deleteMany({ where: { id: sessionId, adminId: me.id } });
  await audit({ adminId: me.id, action: "auth.session_revoked" });
  revalidatePath("/admin/account");
  return { ok: true };
}
