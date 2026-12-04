"use client";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function Field({
  label,
  hint,
  htmlFor,
  children,
  className,
  counter,
}: {
  label: string;
  hint?: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
  counter?: { value: number; min?: number; max: number };
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {counter ? (
          <span
            className={cn(
              "text-xs tabular-nums",
              counter.value > counter.max || (counter.min && counter.value > 0 && counter.value < counter.min)
                ? "text-amber-600"
                : "text-muted-foreground",
            )}
          >
            {counter.value}/{counter.max}
          </span>
        ) : null}
      </div>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Edits a string[] as one item per line. */
export function LinesField({
  label,
  hint,
  value,
  onChange,
  rows = 4,
  action,
}: {
  label: string;
  hint?: string;
  value: string[];
  onChange: (v: string[]) => void;
  rows?: number;
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        {action}
      </div>
      <Textarea
        rows={rows}
        value={value.join("\n")}
        onChange={(e) => onChange(e.target.value.split("\n"))}
        onBlur={(e) => onChange(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))}
        placeholder="One item per line"
      />
      <p className="text-xs text-muted-foreground">{hint ?? "One item per line."}</p>
    </div>
  );
}

export function TextField(props: React.ComponentProps<typeof Input> & { label: string; hint?: string; counterMax?: number }) {
  const { label, hint, counterMax, id, ...rest } = props;
  const len = typeof rest.value === "string" ? rest.value.length : 0;
  return (
    <Field label={label} hint={hint} htmlFor={id} counter={counterMax ? { value: len, max: counterMax } : undefined}>
      <Input id={id} {...rest} />
    </Field>
  );
}
