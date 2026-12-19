"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";
import { smtpCanSend } from "@/lib/email";
import { sendResetLink } from "@/lib/auth/password-reset";

export type ForgotState = { sent?: boolean; error?: string };

const schema = z.object({ email: z.string().trim().toLowerCase().email().max(200) });

export async function requestPasswordReset(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const parsed = schema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: "Enter a valid email address." };
  const { email } = parsed.data;
  const info = await requestInfo();

  const ipLimit = await rateLimit(`reset:ip:${info.ip ?? "unknown"}`, 5, 15 * 60);
  const emailLimit = await rateLimit(`reset:email:${email}`, 3, 60 * 60);
  if (!ipLimit.ok) return { error: "Too many requests. Try again in 15 minutes." };

  // Same answer whether or not the account exists, so this page can't be used to find admin emails.
  if (emailLimit.ok && (await smtpCanSend())) {
    const admin = await db.admin.findUnique({ where: { email } });
    if (admin?.isActive) {
      // Not awaited: a send takes time, and the delay would show which emails have accounts.
      void sendResetLink(admin, info.ip)
        .then(() => audit({ adminId: admin.id, action: "auth.reset_requested", ip: info.ip }))
        .catch((e) => console.error("[auth] could not send reset link", e));
    }
  }
  return { sent: true };
}
