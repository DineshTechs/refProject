"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cancelOtp, login, resendOtp, verifyOtp, type LoginState } from "./actions";

export function LoginForm({ next, pendingOtp }: { next?: string; pendingOtp?: LoginState["otp"] }) {
  const [loginState, loginAction, loginPending] = useActionState<LoginState, FormData>(login, {});
  // Overrides from the code step (verify / resend / cancel). Null means "use the password step's state".
  const [otpState, setOtpState] = useState<LoginState | null>(pendingOtp ? { otp: pendingOtp } : null);
  const [lastLogin, setLastLogin] = useState(loginState);
  if (loginState !== lastLogin) {
    // A new password submit result replaces whatever the code step showed.
    setLastLogin(loginState);
    setOtpState(null);
  }
  const state = otpState ?? loginState;

  if (state.otp) return <OtpStep state={state} setState={setOtpState} />;

  return (
    <form action={loginAction} className="space-y-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <Link href="/admin/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            Forgot password?
          </Link>
        </div>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <Button type="submit" className="w-full" size="lg" disabled={loginPending}>
        {loginPending ? <Loader2 className="animate-spin" /> : null}
        Sign in
      </Button>
    </form>
  );
}

function OtpStep({ state, setState }: { state: LoginState; setState: (s: LoginState) => void }) {
  const [verifyPending, startVerify] = useTransition();
  const [otherPending, startOther] = useTransition();
  const busy = verifyPending || otherPending;

  return (
    <form
      action={(fd) => startVerify(async () => setState(await verifyOtp(state, fd)))}
      className="space-y-4"
    >
      <p className="text-sm text-muted-foreground">
        We emailed a 6-digit code to <span className="font-medium text-foreground">{state.otp?.sentTo}</span>. It
        expires in 10 minutes.
      </p>
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : state.otp?.notice ? (
        <Alert>
          <AlertDescription>{state.otp.notice}</AlertDescription>
        </Alert>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="code">Sign-in code</Label>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 \-]{6,9}"
          maxLength={9}
          placeholder="123456"
          required
          autoFocus
          className="text-center text-lg tracking-[0.4em]"
        />
      </div>
      <Button type="submit" className="w-full" size="lg" disabled={busy}>
        {verifyPending ? <Loader2 className="animate-spin" /> : null}
        Verify and sign in
      </Button>
      <div className="flex items-center justify-between text-sm">
        <Button
          type="button"
          variant="link"
          className="h-auto px-0"
          disabled={busy}
          onClick={() => startOther(async () => setState(await resendOtp()))}
        >
          Send a new code
        </Button>
        <Button
          type="button"
          variant="link"
          className="h-auto px-0 text-muted-foreground"
          disabled={busy}
          onClick={() => startOther(async () => setState(await cancelOtp()))}
        >
          Use a different account
        </Button>
      </div>
    </form>
  );
}
