"use server";

import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { requestInfo } from "@/lib/request";
import { visitorHash } from "@/lib/analytics/track";
import { sendOwnerNotification } from "@/lib/email";

export type FormState = { ok?: boolean; error?: string; message?: string };

export async function subscribeNewsletter(_prev: FormState, fd: FormData): Promise<FormState> {
  if (fd.get("website")) return { ok: true, message: "Thanks!" }; // honeypot
  const email = z.string().trim().toLowerCase().email().max(200).safeParse(fd.get("email"));
  if (!email.success) return { error: "Please enter a valid email address." };
  if (fd.get("consent") !== "on") return { error: "Please confirm you want to receive emails." };
  const info = await requestInfo();
  const rl = await rateLimit(`newsletter:${visitorHash(info) ?? "anon"}`, 5, 3600);
  if (!rl.ok) return { error: "Too many attempts. Please try again later." };
  await db.newsletterSubscriber.upsert({
    where: { email: email.data },
    create: { email: email.data, unsubscribeToken: randomToken(24) },
    update: { status: "ACTIVE", consentAt: new Date() },
  });
  return { ok: true, message: "You're subscribed. You can unsubscribe from any email." };
}

const contactSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(100),
  email: z.string().trim().email("Please enter a valid email.").max(200),
  subject: z.string().trim().max(150).optional(),
  message: z.string().trim().min(10, "Message is too short.").max(5000),
});

export async function sendContactMessage(_prev: FormState, fd: FormData): Promise<FormState> {
  if (fd.get("website")) return { ok: true, message: "Thanks, we received your message." };
  const parsed = contactSchema.safeParse({
    name: fd.get("name"),
    email: fd.get("email"),
    subject: fd.get("subject") || undefined,
    message: fd.get("message"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const info = await requestInfo();
  const rl = await rateLimit(`contact:${visitorHash(info) ?? "anon"}`, 3, 3600);
  if (!rl.ok) return { error: "Too many messages. Please try again later." };
  await db.contactMessage.create({ data: parsed.data });
  const m = parsed.data;
  // Email the owner when SMTP is configured. The message is already saved, so a mail failure is only logged.
  after(() =>
    sendOwnerNotification(`Contact form: ${m.subject || m.name}`, `From: ${m.name} <${m.email}>\n\n${m.message}`, m.email).catch((e) =>
      console.error("[email] contact notification failed:", (e as Error).message),
    ),
  );
  return { ok: true, message: "Thanks, we received your message and will reply by email." };
}
