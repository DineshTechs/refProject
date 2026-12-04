"use client";

import { useActionState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { deleteRedirect, saveRedirect, toggleRedirect, type RedirectState } from "./actions";

export function RedirectForm() {
  const [state, action, pending] = useActionState<RedirectState, FormData>(saveRedirect, {});
  return (
    <form action={action} className="grid gap-2 md:grid-cols-[1fr_1fr_110px_1fr_auto]">
      <Input name="fromPath" placeholder="/old-path" required />
      <Input name="toPath" placeholder="/new-path or https://…" required />
      <select name="statusCode" className="h-9 rounded-lg border bg-background px-2 text-sm" defaultValue="301">
        <option value="301">Permanent</option>
        <option value="302">Temporary</option>
      </select>
      <Input name="note" placeholder="Note (optional)" />
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : null} Add
      </Button>
      {state.error ? <p className="text-sm text-red-600 md:col-span-5">{state.error}</p> : null}
      {state.ok ? <p className="text-sm text-emerald-700 md:col-span-5">Redirect saved.</p> : null}
    </form>
  );
}

export function RedirectRowActions({ id, isActive }: { id: string; isActive: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center justify-end gap-2">
      <Switch checked={isActive} disabled={pending} aria-label="Active" onCheckedChange={(v) => start(() => toggleRedirect(id, v))} />
      <Button
        variant="ghost"
        size="icon"
        aria-label="Delete redirect"
        disabled={pending}
        onClick={() => {
          if (confirm("Delete this redirect?")) start(() => deleteRedirect(id));
        }}
      >
        <Trash2 />
      </Button>
    </div>
  );
}
