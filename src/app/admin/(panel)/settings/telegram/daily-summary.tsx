"use client";

import { useState, useTransition } from "react";
import { Loader2, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/admin/form-fields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveSummaryAction, sendSummaryNowAction } from "./actions";

type Summary = Parameters<typeof saveSummaryAction>[0];

export function DailySummary({ current, linked }: { current: Summary; linked: boolean }) {
  const [form, setForm] = useState(current);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveSummaryAction(form));
      }}
    >
      <label className="flex items-center gap-3 text-sm font-medium">
        <Switch checked={form.enabled} onCheckedChange={(enabled) => setForm({ ...form, enabled })} />
        Send a summary every day
      </label>
      <Field label="Time (India)" htmlFor="summary-time">
        <Input id="summary-time" type="time" required className="w-36" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
      </Field>
      <label className="flex items-start gap-3 text-sm">
        <Checkbox className="mt-0.5" checked={form.to === "everyone"} onCheckedChange={(on) => setForm({ ...form, to: on === true ? "everyone" : "owner" })} />
        <span>
          Also send it to connected team members
          <span className="block text-muted-foreground">Each person sees only what their account allows.</span>
        </span>
      </label>
      {linked ? null : <p className="text-sm text-muted-foreground">Your own Telegram is not connected yet, so you won&apos;t get it. Connect it on the My Account page.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
        <Button type="button" variant="outline" disabled={pending || !linked} onClick={() => run(sendSummaryNowAction)}>
          <Send /> Send one now
        </Button>
      </div>
    </form>
  );
}
