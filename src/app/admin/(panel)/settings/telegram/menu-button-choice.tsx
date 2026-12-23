"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { setMenuButtonAction } from "./actions";

const OPTIONS = [
  { value: "app", label: "Open app", text: "Opens the mini app with every admin section." },
  { value: "commands", label: "Menu", text: "Lists the bot's commands, such as /find and /stats." },
] as const;

type Choice = (typeof OPTIONS)[number]["value"];

/** Saves as soon as one is picked. A refused change goes back by itself. */
export function MenuButtonChoice({ current }: { current: Choice }) {
  const [pending, start] = useTransition();
  const [shown, setShown] = useOptimistic(current);
  const pick = (value: Choice) =>
    start(async () => {
      setShown(value);
      const r = await setMenuButtonAction(value);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  return (
    <fieldset disabled={pending} className="grid gap-2 sm:grid-cols-2">
      <legend className="sr-only">Button next to the message box</legend>
      {OPTIONS.map((o) => (
        <label key={o.value} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-primary/5">
          <input type="radio" name="menu-button" className="mt-0.5 accent-primary" checked={shown === o.value} onChange={() => pick(o.value)} />
          <span>
            <span className="block font-medium">{o.label}</span>
            <span className="text-muted-foreground">{o.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
