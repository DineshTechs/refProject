"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveHomepageSections, saveMenu } from "./layout-actions";

const SECTION_LABELS: Record<string, string> = {
  HERO: "Hero",
  FEATURED_CATEGORIES: "Featured categories",
  TRENDING_PRODUCTS: "Trending products",
  RECENT_PRODUCTS: "Recently added products",
  RECOMMENDED_PRODUCTS: "Recommended products (editor's picks)",
  LATEST_GUIDES: "Latest buying guides",
  POPULAR_COMPARISONS: "Popular comparisons",
  NEWSLETTER: "Newsletter signup",
};

type Section = { id: string; type: string; title: string; subtitle: string; enabled: boolean; position: number; limit: number };

export function HomepageSectionsEditor({ sections: initial }: { sections: Section[] }) {
  const [sections, setSections] = useState(initial);
  const [pending, start] = useTransition();
  const move = (i: number, d: number) => {
    const arr = [...sections];
    const [s] = arr.splice(i, 1);
    arr.splice(i + d, 0, s);
    setSections(arr.map((x, j) => ({ ...x, position: j })));
  };
  const upd = (i: number, patch: Partial<Section>) => setSections(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Homepage sections</CardTitle>
        <CardDescription>Turn sections on or off, reorder them and edit headings. Product sections fill from flags set on each product.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {sections.map((s, i) => (
          <div key={s.id} className="grid gap-2 rounded-md border p-3 md:grid-cols-[auto_1fr_1fr_90px_auto] md:items-center">
            <Switch checked={s.enabled} onCheckedChange={(v) => upd(i, { enabled: v })} aria-label="Enabled" />
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">{SECTION_LABELS[s.type] ?? s.type}</div>
              <Input value={s.title} placeholder="Heading" onChange={(e) => upd(i, { title: e.target.value })} />
            </div>
            <Input value={s.subtitle} placeholder="Subheading (optional)" onChange={(e) => upd(i, { subtitle: e.target.value })} />
            <Input
              type="number"
              min={0}
              max={48}
              title="Items to show"
              value={s.limit}
              onChange={(e) => upd(i, { limit: Number(e.target.value) || 0 })}
            />
            <div className="flex">
              <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon-sm" disabled={i === sections.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                <ArrowDown />
              </Button>
            </div>
          </div>
        ))}
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              await saveHomepageSections(sections.map(({ id, title, subtitle, enabled, position, limit }) => ({ id, title, subtitle, enabled, position, limit })));
              toast.success("Homepage updated");
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Save homepage
        </Button>
      </CardContent>
    </Card>
  );
}

type MenuItem = { id?: string; location: "HEADER" | "FOOTER"; label: string; href: string; position: number };

export function MenuEditor({ items: initial }: { items: MenuItem[] }) {
  const [items, setItems] = useState(initial);
  const [pending, start] = useTransition();
  const render = (location: "HEADER" | "FOOTER") => {
    const list = items.filter((i) => i.location === location);
    return (
      <div className="space-y-2">
        {list.map((item) => {
          const idx = items.indexOf(item);
          return (
            <div key={idx} className="flex gap-2">
              <Input value={item.label} placeholder="Label" onChange={(e) => setItems(items.map((x, j) => (j === idx ? { ...x, label: e.target.value } : x)))} />
              <Input value={item.href} placeholder="/path or https://" onChange={(e) => setItems(items.map((x, j) => (j === idx ? { ...x, href: e.target.value } : x)))} />
              <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => setItems(items.filter((_, j) => j !== idx))}>
                <Trash2 />
              </Button>
            </div>
          );
        })}
        <Button variant="outline" size="sm" onClick={() => setItems([...items, { location, label: "", href: "/", position: list.length }])}>
          <Plus /> Add link
        </Button>
      </div>
    );
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Menus</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-medium">Header</h3>
          {render("HEADER")}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">Footer</h3>
          {render("FOOTER")}
        </div>
        <div className="md:col-span-2">
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const payload = (["HEADER", "FOOTER"] as const).flatMap((loc) =>
                  items.filter((i) => i.location === loc).map((i, p) => ({ location: loc, label: i.label, href: i.href, position: p })),
                );
                const res = await saveMenu(payload);
                if (res.ok) toast.success("Menus saved");
                else toast.error(res.error);
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Save menus
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
