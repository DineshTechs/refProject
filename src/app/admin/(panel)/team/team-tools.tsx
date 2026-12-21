"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, ShieldCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PERMISSIONS, cleanPermissions, effectivePermissions, type Permission } from "@/lib/auth/permissions";
import {
  addMember,
  resetMemberPassword,
  setMemberActive,
  setMemberPermissions,
  setMemberRole,
  setMemberTags,
  type TeamFormState,
  type TeamResult,
} from "./actions";

type MemberRole = "ADMIN" | "EDITOR" | "CUSTOM";

function RoleOptions() {
  return (
    <>
      <option value="EDITOR">Product editor</option>
      <option value="ADMIN">Admin</option>
      <option value="CUSTOM">Custom</option>
    </>
  );
}

/**
 * Tick boxes for every permission. A sub-permission (like "Delete products") is
 * greyed out until its section is ticked. With `name`, the boxes post with a form.
 */
export function PermissionChecklist({
  value,
  onChange,
  name,
  disabled,
}: {
  value: Permission[];
  onChange: (next: Permission[]) => void;
  name?: string;
  disabled?: boolean;
}) {
  const has = new Set(value);
  const toggle = (key: Permission, on: boolean) => {
    const next = new Set(value);
    if (on) next.add(key);
    else next.delete(key);
    onChange(cleanPermissions([...next]));
  };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {PERMISSIONS.map((p) => {
        const needs = "needs" in p ? p.needs : null;
        const blocked = disabled || (needs !== null && !has.has(needs));
        return (
          <label key={p.key} className={`flex items-start gap-2 rounded-md border p-2 text-sm ${needs ? "sm:ml-4" : ""} ${blocked ? "opacity-50" : ""}`}>
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              name={name}
              value={p.key}
              checked={has.has(p.key)}
              disabled={blocked}
              onChange={(e) => toggle(p.key, e.target.checked)}
            />
            <span>
              <span className="font-medium">{p.label}</span>
              <span className="block text-xs text-muted-foreground">{p.text}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

const selectClass = "h-9 rounded-lg border bg-background px-2 text-sm";

export function AddMemberForm() {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(addMember, {});
  const form = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<MemberRole>("EDITOR");
  const [perms, setPerms] = useState<Permission[]>(["products"]);
  useEffect(() => {
    if (state.ok) {
      toast.success("Person added. Share their email and password with them privately.");
      form.current?.reset(); // onReset below puts the role and boxes back too
    }
  }, [state]);
  return (
    <form
      ref={form}
      action={action}
      onReset={() => {
        setRole("EDITOR");
        setPerms(["products"]);
      }}
      className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_170px_auto]"
    >
      <Input name="name" placeholder="Name" required />
      <Input name="email" type="email" placeholder="Email" autoComplete="off" required />
      <Input name="password" type="password" placeholder="Password for them" autoComplete="new-password" required minLength={12} />
      <select name="role" className={selectClass} value={role} onChange={(e) => setRole(e.target.value as MemberRole)} aria-label="Role">
        <RoleOptions />
      </select>
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Add
      </Button>
      {role === "CUSTOM" ? (
        <div className="md:col-span-5">
          <p className="mb-2 text-sm text-muted-foreground">Choose what this person can do. Everyone can always open the dashboard and their own account page.</p>
          <PermissionChecklist name="perm" value={perms} onChange={setPerms} />
        </div>
      ) : null}
      {state.error ? <p className="text-sm text-red-600 md:col-span-5">{state.error}</p> : null}
    </form>
  );
}

export function MemberActions({
  id,
  name,
  role,
  permissions,
  isActive,
}: {
  id: string;
  name: string;
  role: MemberRole;
  permissions: string[];
  isActive: boolean;
}) {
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
        onChange={(e) => run(() => setMemberRole(id, e.target.value as MemberRole), "Role changed")}
      >
        <RoleOptions />
      </select>
      <PermissionsDialog id={id} name={name} current={effectivePermissions(role, permissions)} role={role} />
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

function PermissionsDialog({ id, name, role, current }: { id: string; name: string; role: MemberRole; current: Permission[] }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<Permission[]>(current);
  const [pending, start] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setValue(current);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <ShieldCheck /> Permissions
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>What can {name} do?</DialogTitle>
          <DialogDescription>
            {role === "CUSTOM"
              ? "Tick the sections they may use. Changes apply on their next click; they don't need to sign in again."
              : "Saving makes their role Custom with exactly these sections. They can always open the dashboard and their own account page; only owners can manage the team."}
          </DialogDescription>
        </DialogHeader>
        <PermissionChecklist value={value} onChange={setValue} disabled={pending} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await setMemberPermissions(id, value);
                if (res.ok) {
                  toast.success(`Permissions saved for ${name}`);
                  setOpen(false);
                } else toast.error(res.error);
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : null} Save permissions
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
