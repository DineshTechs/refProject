import crypto from "node:crypto";

/** Pure helpers for emailed sign-in codes (no database, safe to unit test). */

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60_000; // code valid for 10 minutes
export const OTP_MAX_ATTEMPTS = 5; // wrong codes before the password is needed again
export const OTP_MAX_SENDS = 5; // codes per sign-in (first + resends)
export const OTP_RESEND_COOLDOWN_MS = 30_000;

/** A uniformly random 6-digit code, leading zeros kept. */
export function generateOtp(): string {
  return crypto.randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, "0");
}

/** Keeps digits only, so "123 456" or "123-456" are accepted. */
export function normalizeOtp(input: string): string {
  return input.replace(/\D+/g, "");
}

/** HMAC of the code bound to its challenge, so a hash can't be reused for another sign-in. */
export function hashOtp(secret: string, challengeId: string, code: string): string {
  return crypto.createHmac("sha256", secret).update(`login-otp:${challengeId}:${code}`).digest("hex");
}

export function otpMatches(secret: string, challengeId: string, code: string, storedHash: string): boolean {
  const normalized = normalizeOtp(code);
  if (normalized.length !== OTP_LENGTH) return false;
  const a = Buffer.from(hashOtp(secret, challengeId, normalized));
  const b = Buffer.from(storedHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** "dinesh@example.com" -> "di****@example.com" for showing where the code went. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const shown = user.slice(0, Math.min(2, Math.max(1, user.length - 1)));
  return `${shown}${"*".repeat(Math.max(2, user.length - shown.length))}@${domain}`;
}
