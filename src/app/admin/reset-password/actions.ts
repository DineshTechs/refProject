"use server";

import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { passwordPolicyError } from "@/lib/auth/password";
import { findReset, notifyPasswordChanged, setPasswordAndRevoke } from "@/lib/auth/password-reset";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";

export type ResetState = { error?: string };

export async function resetPassword(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const info = await requestInfo();
  const limit = await rateLimit(`reset-submit:ip:${info.ip ?? "unknown"}`, 20, 15 * 60);
  if (!limit.ok) return { error: "Too many attempts. Try again in 15 minutes." };

  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "").slice(0, 200);
  const confirm = String(formData.get("confirm") ?? "").slice(0, 200);
  if (password !== confirm) return { error: "The two passwords don't match." };
  const policy = passwordPolicyError(password);
  if (policy) return { error: policy };

  const reset = await findReset(token);
  if (!reset) return { error: "This reset link has expired or was already used. Ask for a new one." };

  await setPasswordAndRevoke(reset.admin, password);
  await audit({ adminId: reset.adminId, action: "auth.password_reset", ip: info.ip });
  await notifyPasswordChanged(reset.admin.email, info.ip);
  redirect("/admin/login?reset=1");
}
