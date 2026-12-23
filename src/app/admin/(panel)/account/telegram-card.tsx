"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { connectTelegram, disconnectTelegram } from "./actions";

export function TelegramCard({ connectedAs, botUsername, isOwner }: { connectedAs: string | null; botUsername: string; isOwner: boolean }) {
  const [password, setPassword] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await connectTelegram(password);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setPassword("");
      setUrl(r.url);
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Telegram</CardTitle>
        <CardDescription>
          {connectedAs
            ? `Connected to ${connectedAs}. That Telegram account can control the site with your access and open the app without your password.`
            : "Connect your Telegram account to control the site from the bot and its mini app, with the same access you have here."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {connectedAs ? (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await disconnectTelegram();
                setUrl(null);
                toast.success("Telegram disconnected.");
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : null} Disconnect Telegram
          </Button>
        ) : !botUsername ? (
          <p className="text-sm text-muted-foreground">
            {isOwner ? (
              <>
                First set up the bot in{" "}
                <Link href="/admin/settings/telegram" className="font-medium text-primary underline underline-offset-2">
                  Telegram Bot
                </Link>
                .
              </>
            ) : (
              "The site owner has not set up the bot yet."
            )}
          </p>
        ) : url ? (
          <div className="space-y-3 text-sm">
            <p>Open the bot and tap Start. This link works once, for 10 minutes. Don&apos;t share it.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <Send /> Open @{botUsername}
                </a>
              </Button>
              <Button variant="outline" onClick={() => router.refresh()}>
                I tapped Start
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={connect} className="flex max-w-md flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1 space-y-2">
              <Label htmlFor="telegram-password">Your password</Label>
              <Input id="telegram-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Send />} Connect Telegram
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
