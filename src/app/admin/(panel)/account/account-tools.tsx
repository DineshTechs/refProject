"use client";

import { useActionState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { changePassword, signOutDevice, signOutOtherDevices, type AccountResult, type PasswordState } from "./actions";

export function ChangePasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePassword, {});
  return (
    <form action={action} className="grid max-w-md gap-4">
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : state.ok ? (
        <Alert>
          <AlertDescription>Password changed. Your other devices were signed out.</AlertDescription>
        </Alert>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="current">Current password</Label>
        <Input id="current" name="current" type="password" autoComplete="current-password" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
        <p className="text-xs text-muted-foreground">At least 12 characters, with letters and numbers.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Repeat new password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          Change password
        </Button>
      </div>
    </form>
  );
}

function useResult() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<AccountResult>, done: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(done);
      else toast.error(r.error);
    });
  return [pending, run] as const;
}

export function SignOutOthersButton({ disabled }: { disabled?: boolean }) {
  const [pending, run] = useResult();
  return (
    <Button variant="outline" size="sm" disabled={disabled || pending} onClick={() => run(signOutOtherDevices, "Other devices signed out.")}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      Sign out all other devices
    </Button>
  );
}

export function SignOutDeviceButton({ id }: { id: string }) {
  const [pending, run] = useResult();
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => signOutDevice(id), "Device signed out.")}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      Sign out
    </Button>
  );
}
