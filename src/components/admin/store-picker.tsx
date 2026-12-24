"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { STORE_KEYS, STORES, type Store } from "@/lib/scraper/stores";

/** Tick boxes for the stores to look in. At least one stays ticked. */
export function StorePicker({ value, onChange }: { value: Store[]; onChange: (stores: Store[]) => void }) {
  return (
    <fieldset className="text-sm">
      <legend className="mb-2 font-medium">Stores</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {STORE_KEYS.map((key) => {
          const on = value.includes(key);
          return (
            <label key={key} className="flex cursor-pointer items-center gap-2">
              <Checkbox checked={on} disabled={on && value.length === 1} onCheckedChange={(v) => onChange(STORE_KEYS.filter((k) => (k === key ? v === true : value.includes(k))))} />
              {STORES[key].label}
            </label>
          );
        })}
      </div>
      {value.includes("myntra") && value.length > 1 ? <p className="mt-1.5 text-xs text-muted-foreground">Myntra is only asked for fashion, beauty and home textiles.</p> : null}
    </fieldset>
  );
}
