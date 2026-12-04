"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Suggestion = { type: "product" | "category" | "guide"; title: string; href: string; meta?: string };
const RECENT_KEY = "recent-searches";

export function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((s) => typeof s === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
export function pushRecent(q: string) {
  try {
    const list = [q, ...readRecent().filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // storage unavailable
  }
}

export function SearchBox({ className, defaultValue = "", autoFocus }: { className?: string; defaultValue?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    // Short terms show no suggestions (derived during render), so there is nothing to fetch.
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (res.ok) setItems((await res.json()).items ?? []);
      } catch {
        // aborted or offline
      }
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const go = (term: string) => {
    const t = term.trim();
    if (!t) return;
    pushRecent(t);
    setOpen(false);
    router.push(`/search?q=${encodeURIComponent(t)}`);
  };

  const showRecent = q.trim().length < 2 && recent.length > 0;
  const options: { label: string; href?: string; meta?: string; recent?: boolean }[] = showRecent
    ? recent.map((r) => ({ label: r, recent: true }))
    : (q.trim().length < 2 ? [] : items).map((i) => ({ label: i.title, href: i.href, meta: i.meta ?? i.type }));

  return (
    <div ref={boxRef} className={cn("relative", className)}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (active >= 0 && options[active]) {
            const o = options[active];
            if (o.href) {
              setOpen(false);
              router.push(o.href);
            } else go(o.label);
          } else go(q);
        }}
      >
        <label htmlFor={`${listId}-input`} className="sr-only">
          Search products and guides
        </label>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          id={`${listId}-input`}
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder="Search products, brands, guides…"
          className="h-10 w-full rounded-full border bg-background pr-9 pl-9 text-sm outline-none focus:ring-2 focus:ring-ring/40"
          value={q}
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          onFocus={() => {
            setRecent(readRecent());
            setOpen(true);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, options.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, -1));
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {q ? (
          <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground">
            <X className="size-4" />
          </button>
        ) : null}
      </form>
      {open && options.length > 0 ? (
        <ul id={listId} role="listbox" className="absolute z-50 mt-1 w-full overflow-hidden rounded-xl border bg-popover py-1 text-sm shadow-lg">
          {showRecent ? <li className="px-3 py-1 text-xs text-muted-foreground">Recent searches</li> : null}
          {options.map((o, i) => (
            <li
              key={`${o.label}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={active === i}
              className={cn("flex cursor-pointer items-center gap-2 px-3 py-2", active === i && "bg-muted")}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                if (o.href) {
                  setOpen(false);
                  router.push(o.href);
                } else go(o.label);
              }}
            >
              {o.recent ? <Clock className="size-3.5 text-muted-foreground" /> : <Search className="size-3.5 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.meta ? <span className="text-xs text-muted-foreground capitalize">{o.meta}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
