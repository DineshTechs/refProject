"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TELEGRAM_APP_FLAG } from "@/components/admin/telegram-shell";

export function TelegramSignIn({ to, botUsername }: { to: string; botUsername: string }) {
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const signIn = async () => {
      // Telegram adds the signed data after the # of the address. Read directly, so signing in works without its script.
      const initData = new URLSearchParams(window.location.hash.slice(1)).get("tgWebAppData");
      if (!initData) throw new Error("Open this page from the Telegram bot.");
      const res = await fetch("/api/telegram/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData, to }),
      });
      const data = (await res.json().catch(() => ({}))) as { to?: string; error?: string };
      if (!res.ok || !data.to) throw new Error(data.error ?? "Could not sign in. Try again.");
      sessionStorage.setItem(TELEGRAM_APP_FLAG, "1");
      // The # part goes along: Telegram's script reads its settings from it.
      window.location.replace(data.to + window.location.hash);
    };
    signIn().catch((e: Error) => setProblem(e.message));
  }, [to]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      {problem ? (
        <>
          <h1 className="text-lg font-semibold">Not signed in</h1>
          <p className="max-w-sm text-sm text-muted-foreground">{problem}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            To connect Telegram, sign in below once, open My Account and choose Connect Telegram.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {botUsername ? (
              <Button asChild>
                <a href={`https://t.me/${botUsername}`}>Open the bot</a>
              </Button>
            ) : null}
            <Button variant="outline" asChild>
              <Link href="/admin/account" prefetch={false}>
                Sign in with password
              </Link>
            </Button>
          </div>
        </>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" /> Signing in…
        </p>
      )}
    </main>
  );
}
