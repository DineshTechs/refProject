"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAdminFetch } from "@/components/admin/csrf";
import { StatusBadge } from "@/components/admin/status-badge";
import type { AutoGuideStatus } from "@/lib/guides/auto";

/** Automatic guides that are not in the list below yet, with their progress. `writing`: AI is filling in a guide of the list. */
export function GuidesInProgress({ initial, writing }: { initial: AutoGuideStatus["guides"]; writing: boolean }) {
  const adminFetch = useAdminFetch();
  const router = useRouter();
  const [guides, setGuides] = useState(initial);
  const finished = useRef(initial.filter((g) => g.guide).length);
  const open = guides.filter((g) => !g.guide);
  const active = open.some((g) => g.status === "QUEUED" || g.status === "RUNNING");

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const next = (await adminFetch<AutoGuideStatus>("/api/admin/auto-guides")).guides;
        if (stop) return;
        setGuides(next);
        const done = next.filter((g) => g.guide).length;
        // A finished guide belongs in the list, which the server renders.
        if (done !== finished.current || writing) router.refresh();
        finished.current = done;
      } catch {
        /* try again on the next tick */
      }
    };
    // Also once on arrival: going back can show an older copy of this page.
    const first = setTimeout(load, 0);
    const timer = active || writing ? setInterval(load, 5000) : null;
    return () => {
      stop = true;
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [active, writing, adminFetch, router]);

  if (!open.length) return null;
  return (
    <section aria-label="Guides being made" className="mb-4 rounded-lg border bg-background p-4 text-sm">
      <h2 className="font-medium">Guides being made</h2>
      <p className="text-xs text-muted-foreground">The work goes on if you leave this page. Finished guides move to the list below.</p>
      <ul className="mt-2 divide-y">
        {open.map((g) => (
          <li key={g.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="font-medium">{g.title}</span>
            {g.status === "QUEUED" || g.status === "RUNNING" ? (
              <span className="flex items-center gap-1 text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> {g.step}…
              </span>
            ) : (
              <>
                <StatusBadge value={g.blocked ? "NEEDS_YOU" : g.status} />
                <Link href="/admin/guides/auto" className="text-primary underline">
                  {g.blocked ? "Continue" : "See why"}
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
