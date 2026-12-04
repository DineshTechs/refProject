"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { sendContactMessage, subscribeNewsletter, type FormState } from "@/app/(site)/newsletter-actions";

const honeypot = (
  <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
    <label>
      Website <input name="website" tabIndex={-1} autoComplete="off" />
    </label>
  </div>
);

const inputCls = "h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring/40";

export function NewsletterForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(subscribeNewsletter, {});
  if (state.ok) return <p className="text-sm font-medium text-emerald-700">{state.message}</p>;
  return (
    <form action={action} className="relative w-full max-w-md space-y-2">
      {honeypot}
      <div className="flex gap-2">
        <label htmlFor="nl-email" className="sr-only">
          Email address
        </label>
        <input id="nl-email" name="email" type="email" required placeholder="you@example.com" className={inputCls} />
        <button type="submit" disabled={pending} className="h-10 shrink-0 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {pending ? <Loader2 className="size-4 animate-spin" /> : "Subscribe"}
        </button>
      </div>
      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <input type="checkbox" name="consent" required className="mt-0.5" /> I agree to receive emails and accept the{" "}
        <Link href="/privacy-policy" className="underline">
          privacy policy
        </Link>
        .
      </label>
      {state.error ? <p className="text-sm text-red-600">{state.error}</p> : null}
    </form>
  );
}

export function ContactForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(sendContactMessage, {});
  if (state.ok) return <p className="rounded-lg border bg-emerald-50 p-4 text-sm text-emerald-800">{state.message}</p>;
  return (
    <form action={action} className="relative max-w-xl space-y-4">
      {honeypot}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium">
          Name
          <input name="name" required maxLength={100} className={inputCls} />
        </label>
        <label className="space-y-1.5 text-sm font-medium">
          Email
          <input name="email" type="email" required maxLength={200} className={inputCls} />
        </label>
      </div>
      <label className="block space-y-1.5 text-sm font-medium">
        Subject (optional)
        <input name="subject" maxLength={150} className={inputCls} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Message
        <textarea name="message" required minLength={10} maxLength={5000} rows={6} className={`${inputCls} h-auto py-2`} />
      </label>
      {state.error ? <p className="text-sm text-red-600">{state.error}</p> : null}
      <button type="submit" disabled={pending} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-60">
        {pending ? <Loader2 className="size-4 animate-spin" /> : null} Send message
      </button>
    </form>
  );
}
