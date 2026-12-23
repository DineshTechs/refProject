"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveBudgetAction, savePriceAction } from "./actions";

const toNumber = (s: string) => (s.trim() === "" ? NaN : Number(s));

function useSave() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (save: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, after?: () => void) =>
    start(async () => {
      const res = await save();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(done);
      after?.();
      router.refresh();
    });
  return { pending, run };
}

export function BudgetEditor({ account, name, current }: { account: string; name: string; current: { mode: "credit" | "monthly"; amount: number } | null }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"credit" | "monthly">(current?.mode ?? "credit");
  const [amount, setAmount] = useState(current?.mode === "monthly" ? String(current.amount) : "");
  const { pending, run } = useSave();
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {current ? "Update" : "Set balance or budget"}
      </Button>
    );
  const value = toNumber(amount);
  return (
    <form
      className="space-y-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!(value >= 0)) {
          toast.error("Enter an amount in dollars.");
          return;
        }
        run(() => saveBudgetAction(account, mode, value), `${name} saved`, () => setOpen(false));
      }}
    >
      <div className="flex flex-wrap gap-2">
        <select aria-label="Type" className="h-9 rounded-lg border bg-background px-2" value={mode} onChange={(e) => setMode(e.target.value as "credit" | "monthly")}>
          <option value="credit">Credit left now</option>
          <option value="monthly">Monthly budget</option>
        </select>
        <Input aria-label="Amount in US dollars" className="w-32" type="number" min={0} step="0.01" placeholder="US$" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <p className="text-xs text-muted-foreground">
        {mode === "credit" ? "Copy the balance from the billing page. New use is taken off from now on." : "Starts again on the 1st of each month (IST)."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        {current ? (
          <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={() => run(() => saveBudgetAction(account, mode, null), `${name} removed`, () => setOpen(false))}>
            Remove
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function PriceEditor({ models, custom }: { models: string[]; custom: { model: string; input: number; output: number }[] }) {
  const [model, setModel] = useState("");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const { pending, run } = useSave();
  return (
    <div className="space-y-3 text-sm">
      {custom.length ? (
        <ul className="space-y-1">
          {custom.map((p) => (
            <li key={p.model} className="flex flex-wrap items-center gap-x-3">
              <span className="font-medium">{p.model}</span>
              <span className="text-muted-foreground tabular-nums">
                ${p.input} in · ${p.output} out
              </span>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => savePriceAction(p.model, null), "Price removed")}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const price = { input: toNumber(input), output: toNumber(output) };
          if (!(price.input >= 0) || !(price.output >= 0)) {
            toast.error("Enter both prices.");
            return;
          }
          run(() => savePriceAction(model, price), "Price saved", () => {
            setModel("");
            setInput("");
            setOutput("");
          });
        }}
      >
        <Input aria-label="Model" className="w-56" list="ai-usage-models" placeholder="Model name" value={model} onChange={(e) => setModel(e.target.value)} />
        <datalist id="ai-usage-models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <Input aria-label="Input price" className="w-32" type="number" min={0} step="any" placeholder="$ input" value={input} onChange={(e) => setInput(e.target.value)} />
        <Input aria-label="Output price" className="w-32" type="number" min={0} step="any" placeholder="$ output" value={output} onChange={(e) => setOutput(e.target.value)} />
        <Button type="submit" variant="outline" disabled={pending || !model.trim()}>
          {pending ? <Loader2 className="animate-spin" /> : null} Save price
        </Button>
      </form>
    </div>
  );
}
