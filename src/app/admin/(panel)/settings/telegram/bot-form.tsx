"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/admin/form-fields";
import { TestButton } from "@/components/admin/test-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { botStatusAction, connectBotAction, disconnectBotAction } from "./actions";

export function BotForm({ connected, masked }: { connected: boolean; masked: string }) {
  const [token, setToken] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message);
        setToken("");
      } else toast.error(r.message);
    });

  return (
    <div className="space-y-4">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => connectBotAction(token));
        }}
      >
        <Field label="Bot token" htmlFor="bot-token" hint={connected ? `Saved: ${masked}. Enter a token only to change the bot or connect it again.` : "Stored encrypted on the server and never shown again."}>
          <Input id="bot-token" type="password" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:ABCdef…" />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save and connect
        </Button>
      </form>
      {connected ? (
        <div className="flex flex-wrap items-start gap-2 border-t pt-4">
          <TestButton label="Check connection" run={botStatusAction} />
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (confirm("Disconnect the bot? Nobody can control the site from Telegram until you connect one again.")) run(disconnectBotAction);
            }}
          >
            Disconnect bot
          </Button>
        </div>
      ) : null}
    </div>
  );
}
