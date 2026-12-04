"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Check, Columns3, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Visitor-side product comparison selection, stored in localStorage (max 4). */
const KEY = "compare-items";
const MAX = 4;
type Item = { id: string; title: string };
const listeners = new Set<() => void>();
let snapshot: Item[] = [];
let raw = "";

function read(): Item[] {
  try {
    const r = localStorage.getItem(KEY) ?? "[]";
    if (r !== raw) {
      raw = r;
      const v = JSON.parse(r);
      snapshot = Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && typeof x.title === "string").slice(0, MAX) : [];
    }
  } catch {
    snapshot = [];
  }
  return snapshot;
}
function write(items: Item[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX)));
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
}
const EMPTY: Item[] = [];
function useCompare() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      const onStorage = (e: StorageEvent) => e.key === KEY && cb();
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", onStorage);
      };
    },
    read,
    () => EMPTY,
  );
}

export function CompareToggle({ id, title, className }: { id: string; title: string; className?: string }) {
  const items = useCompare();
  const selected = items.some((i) => i.id === id);
  const full = items.length >= MAX && !selected;
  return (
    <button
      type="button"
      disabled={full}
      aria-pressed={selected}
      title={full ? `You can compare up to ${MAX} products` : undefined}
      onClick={() => write(selected ? items.filter((i) => i.id !== id) : [...items, { id, title }])}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition disabled:opacity-50",
        selected ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted",
        className,
      )}
    >
      {selected ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
      {selected ? "Added to compare" : "Compare"}
    </button>
  );
}

export function CompareTray() {
  const items = useCompare();
  if (!items.length) return null;
  return (
    <div className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-xl border bg-background p-3 shadow-lg">
      <Columns3 className="size-4 text-primary" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {items.map((i) => (
          <span key={i.id} className="inline-flex max-w-48 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
            <span className="truncate">{i.title}</span>
            <button type="button" aria-label={`Remove ${i.title}`} onClick={() => write(items.filter((x) => x.id !== i.id))}>
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => write([])}>
        Clear
      </button>
      {items.length >= 2 ? (
        <Link href={`/compare?ids=${items.map((i) => i.id).join(",")}`} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
          Compare {items.length}
        </Link>
      ) : (
        <span className="text-xs text-muted-foreground">Add one more to compare</span>
      )}
    </div>
  );
}
