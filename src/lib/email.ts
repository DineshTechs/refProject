import "server-only";
import nodemailer from "nodemailer";
import { getSecret, getSettings } from "@/lib/settings";

/** True when Admin > Settings > Website > Google & email has enough SMTP details to send. */
export async function emailConfigured(): Promise<boolean> {
  const s = await getSettings("smtp");
  return !!(s.host && s.from && s.notifyEmail);
}

/**
 * Sends a plain-text notification to the site owner (SMTP "Send notifications to").
 * Returns false when SMTP is not configured. Throws on SMTP errors so callers can report them.
 */
export async function sendOwnerNotification(subject: string, text: string, replyTo?: string): Promise<boolean> {
  const s = await getSettings("smtp");
  if (!s.host || !s.from || !s.notifyEmail) return false;
  const password = await getSecret("smtp", "password");
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    auth: s.user ? { user: s.user, pass: password } : undefined,
  });
  // Strip newlines from header values to prevent header injection.
  const clean = (v: string) => v.replace(/[\r\n]+/g, " ").slice(0, 200);
  await transport.sendMail({ from: s.from, to: s.notifyEmail, subject: clean(subject), text, replyTo: replyTo ? clean(replyTo) : undefined });
  return true;
}

/** True when SMTP can send mail at all (host and From address are set). */
export async function smtpCanSend(): Promise<boolean> {
  const s = await getSettings("smtp");
  return !!(s.host && s.from);
}

/** Sends a plain-text email to one address. Throws when SMTP is not configured or sending fails. */
export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const s = await getSettings("smtp");
  if (!s.host || !s.from) throw new Error("SMTP is not configured.");
  const password = await getSecret("smtp", "password");
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    auth: s.user ? { user: s.user, pass: password } : undefined,
  });
  const clean = (v: string) => v.replace(/[\r\n]+/g, " ").slice(0, 200);
  await transport.sendMail({ from: s.from, to: clean(to), subject: clean(subject), text });
}
