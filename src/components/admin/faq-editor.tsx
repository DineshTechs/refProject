"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

export type FaqItem = { question: string; answer: string };

export function FaqEditor({ value, onChange, action }: { value: FaqItem[]; onChange: (v: FaqItem[]) => void; action?: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Label>FAQs</Label>
        <div className="flex gap-2">
          {action}
          <Button type="button" size="xs" variant="outline" onClick={() => onChange([...value, { question: "", answer: "" }])}>
            <Plus /> Add
          </Button>
        </div>
      </div>
      {value.length === 0 ? <p className="text-sm text-muted-foreground">No FAQs yet.</p> : null}
      {value.map((f, i) => (
        <div key={i} className="space-y-2 rounded-md border p-3">
          <div className="flex gap-2">
            <Input
              placeholder="Question"
              value={f.question}
              onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))}
            />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove FAQ" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
          <Textarea
            rows={3}
            placeholder="Answer (only verified information)"
            value={f.answer}
            onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))}
          />
        </div>
      ))}
    </div>
  );
}
