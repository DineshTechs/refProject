"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { addMember, resetMemberPassword, setMemberActive, setMemberRole, setMemberTags, type TeamFormState, type TeamResult } from "./actions";

const selectClass = "h-9 rounded-lg border bg-background px-2 text-sm";

export function AddMemberForm() {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(addMember, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      toast.success("Person added. Share their email and password with them privately.");
      form.current?.reset();
    }
  }, [state]);
  return (
    <form ref={form} action={action} className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_170px_auto]">
      <Input name="name" placeholder="Name" required />
      <Input name="email" type="email" placeholder="Email" autoComplete="off" required />
      <Input name="password" type="password" placeholder="Password for them" autoComplete="new-password" required minLength={12} />
      <select name="role" className={selectClass} defaultValue="EDITOR" aria-label="Role">
        <option value="EDITOR">Product editor</option>
        <option value="ADMIN">Admin</option>
      </select>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Add
      </Button>
      {state.error ? <p className="text-sm text-red-600 md:col-span-5">{state.error}</p> : null}
    </form>
  );
}

export function MemberActions({ id, name, role, isActive }: { id: string; name: string; role: "ADMIN" | "EDITOR"; isActive: boolean }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<TeamResult>, done: string) =>
    start(async () => {
      const res = await fn();
      if (res.ok) toast.success(done);
      else toast.error(res.error);
    });
  return (
    <div className="flex items-center justify-end gap-2">
      <select
        className={selectClass}
        value={role}
        disabled={pending}
        aria-label={`Role for ${name}`}
        onChange={(e) => run(() => setMemberRole(id, e.target.value as "ADMIN" | "EDITOR"), "Role changed")}
      >
        <option value="EDITOR">Product editor</option>
        <option value="ADMIN">Admin</option>
      </select>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => {
          const pw = prompt(`New password for ${name} (12+ characters with letters and numbers):`);
          if (pw) run(() => resetMemberPassword(id, pw), "Password changed. They are signed out everywhere.");
        }}
      >
        <KeyRound /> Password
      </Button>
      <label className="flex items-center gap-2 text-sm">
        <Switch
          checked={isActive}
          disabled={pending}
          onCheckedChange={(v) => {
            if (v || confirm(`Deactivate ${name}? They are signed out and cannot sign in until you turn this back on.`))
              run(() => setMemberActive(id, v), v ? "Access turned on" : "Access turned off");
          }}
        />
        Active
      </label>
    </div>
  );
}

export function MemberTags({ id, name, tags }: { id: string; name: string; tags: string[] }) {
  const [value, setValue] = useState(tags.join(", "));
  const [pending, start] = useTransition();
  const changed = value.trim() !== tags.join(", ");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await setMemberTags(id, value);
          if (res.ok) toast.success("Tracking IDs saved");
          else toast.error(res.error);
        });
      }}
    >
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="name-21, name2-21" className="h-8 w-48" aria-label={`Tracking IDs for ${name}`} />
      {changed ? (
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
      ) : null}
    </form>
  );
}
