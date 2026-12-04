"use client";

import { useEffect, useState, useTransition } from "react";
import { Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/admin/status-badge";
import { searchProductsForPicker, type PickerProduct } from "@/app/admin/(panel)/editorial-actions";

/** Search box that lists matching products with an "Add" button. */
export function ProductPicker({ exclude, onPick, disabled }: { exclude: string[]; onPick: (p: PickerProduct) => void; disabled?: boolean }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PickerProduct[]>([]);
  const [pending, start] = useTransition();

  useEffect(() => {
    const t = setTimeout(() => start(async () => setResults(await searchProductsForPicker(q))), 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search products by title, brand or ASIN" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
        {results.filter((r) => !exclude.includes(r.id)).length === 0 ? (
          <li className="p-3 text-sm text-muted-foreground">{pending ? "Searching…" : "No matching products."}</li>
        ) : (
          results
            .filter((r) => !exclude.includes(r.id))
            .map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-2 text-sm">
                {r.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.image} alt="" className="size-9 shrink-0 rounded object-contain" />
                ) : (
                  <div className="size-9 shrink-0 rounded bg-muted" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate">{r.title}</div>
                  <div className="text-xs text-muted-foreground">{r.asin}</div>
                </div>
                <StatusBadge value={r.status} />
                <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onPick(r)}>
                  <Plus /> Add
                </Button>
              </li>
            ))
        )}
      </ul>
    </div>
  );
}
