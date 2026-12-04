"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TestButton({
  label,
  run,
  withInput,
}: {
  label: string;
  run: (input?: string) => Promise<{ ok: boolean; message: string }>;
  withInput?: { placeholder: string };
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [value, setValue] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {withInput ? <Input className="w-48" placeholder={withInput.placeholder} value={value} onChange={(e) => setValue(e.target.value)} /> : null}
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setResult(await run(value || undefined));
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : null}
          {label}
        </Button>
      </div>
      {result ? (
        <p className={`flex items-start gap-1.5 text-sm ${result.ok ? "text-emerald-700" : "text-red-600"}`}>
          {result.ok ? <CheckCircle2 className="mt-0.5 size-4" /> : <XCircle className="mt-0.5 size-4" />} {result.message}
        </p>
      ) : null}
    </div>
  );
}
