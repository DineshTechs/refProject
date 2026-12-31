"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Rocket, Wrench } from "lucide-react";
import { fixAllProductSeo } from "@/app/admin/(panel)/seo/actions";
import { bulkProductAction } from "@/app/admin/(panel)/products/actions";
import { entryPages, visibleNav, type NavAccess } from "@/components/admin/nav";
import { useKeptState } from "@/components/admin/kept-state";
import { ImportProgress, type ImportItem } from "@/components/admin/import-progress";
import { ScoreBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { formatNumber } from "@/lib/format";
import { fixProductSeoAction, quickAddAction } from "./actions";

type Draft = { id: string; title: string; seoScore: number | null; image: string | null };

export function QuickControls({
  stats,
  drafts,
  canFixAll,
  access,
}: {
  stats: { label: string; value: number; href: string }[];
  drafts: Draft[];
  canFixAll: boolean;
  access: NavAccess;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [items, setItems] = useKeptState<ImportItem[]>("quick:items", []);
  // Which button is working, so only that one shows it.
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  const run = (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    start(async () => {
      try {
        await fn();
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setBusy(null);
        router.refresh();
      }
    });
  };

  const add = (mode: "DRAFT" | "PUBLISH") =>
    run(mode, async () => {
      const res = await quickAddAction(text, mode);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setItems(res.items);
      setText("");
    });

  const icon = (key: string, idle: React.ReactNode) => (busy === key ? <Loader2 className="animate-spin" /> : idle);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-3 gap-2">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="rounded-xl border bg-background p-3 transition-colors hover:border-primary/40">
            <span className="block text-2xl font-semibold tabular-nums">{formatNumber(s.value)}</span>
            <span className="text-xs text-muted-foreground">{s.label}</span>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add products</CardTitle>
          <CardDescription>Paste Amazon India, Flipkart or Myntra links, or what their apps share. Details, content and SEO are done for you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea aria-label="Product links" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.amazon.in/dp/…" />
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-11" variant="outline" disabled={!!busy || !text.trim()} onClick={() => add("DRAFT")}>
              {icon("DRAFT", <Plus />)} Save as draft
            </Button>
            <Button className="h-11" disabled={!!busy || !text.trim()} onClick={() => add("PUBLISH")}>
              {icon("PUBLISH", <Rocket />)} Publish
            </Button>
          </div>
        </CardContent>
      </Card>

      <ImportProgress items={items} setItems={setItems} storageKey="quick-add:last" />

      {canFixAll ? (
        <Button
          variant="outline"
          className="h-11 bg-background"
          disabled={!!busy}
          onClick={() =>
            run("seo", async () => {
              toast.success((await fixAllProductSeo()).message);
            })
          }
        >
          {icon("seo", <Wrench />)} Fix SEO for all products
        </Button>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Newest drafts</CardTitle>
        </CardHeader>
        <CardContent>
          {drafts.length ? (
            <ul className="divide-y">
              {drafts.map((d) => (
                <li key={d.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <Link href={`/admin/products/${d.id}`} className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {d.image ? <img src={d.image} alt="" className="size-12 shrink-0 rounded-md border bg-white object-contain" /> : <span className="size-12 shrink-0 rounded-md border bg-muted" />}
                    <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium">{d.title}</span>
                    <ScoreBadge score={d.seoScore} />
                  </Link>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      className="h-10"
                      disabled={!!busy}
                      onClick={() =>
                        run(`seo:${d.id}`, async () => {
                          const r = await fixProductSeoAction(d.id);
                          (r.ok ? toast.success : toast.warning)(r.message, { duration: 12000 });
                          router.refresh();
                        })
                      }
                    >
                      {icon(`seo:${d.id}`, <Wrench />)} Fix SEO
                    </Button>
                    <Button
                      className="h-10"
                      disabled={!!busy}
                      onClick={() =>
                        run(`pub:${d.id}`, async () => {
                          const r = await bulkProductAction({ action: "publish", ids: [d.id] });
                          if (r.ok) toast.success("Published.");
                          else toast.error(r.error);
                        })
                      }
                    >
                      {icon(`pub:${d.id}`, <Rocket />)} Publish
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No drafts. New imports saved as drafts show up here.</p>
          )}
        </CardContent>
      </Card>

      <nav aria-label="All sections" className="grid gap-4">
        {visibleNav(access).map((section) => (
          <div key={section.title ?? "top"}>
            {section.title ? <h2 className="mb-2 text-sm font-medium">{section.title}</h2> : null}
            <div className="grid grid-cols-3 gap-2">
              {section.entries
                .flatMap(entryPages)
                .filter((p) => p.href !== "/admin/quick")
                .map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className="flex flex-col items-center gap-1.5 rounded-xl border bg-background p-3 text-center text-xs transition-colors hover:border-primary/40">
                    <Icon className="size-5 text-primary" />
                    {label}
                  </Link>
                ))}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );
}
