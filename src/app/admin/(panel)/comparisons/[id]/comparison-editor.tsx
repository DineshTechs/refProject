"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Loader2, Sparkles, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { ProductPicker } from "@/components/admin/product-picker";
import { Field } from "@/components/admin/form-fields";
import { StatusBadge } from "@/components/admin/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { PickerProduct } from "../../editorial-actions";
import { deleteComparisonAction, generateComparisonAction, saveComparisonAction, setComparisonStatusAction } from "../../editorial-actions";

type Value = {
  title: string;
  slug: string;
  summary: string;
  verdict: string;
  products: PickerProduct[];
  seo: { metaTitle: string; metaDescription: string; noindex: boolean };
};

export function ComparisonEditor({
  id,
  status,
  initial,
  aiReady,
  blockers,
}: {
  id: string | null;
  status: string;
  initial: Value;
  aiReady: boolean;
  blockers: string[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, startSave] = useTransition();
  const [generating, startGen] = useTransition();
  const set = <K extends keyof Value>(k: K, v: Value[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = (publish?: "PUBLISHED") =>
    startSave(async () => {
      const r = await saveComparisonAction(id, { ...form, productIds: form.products.map((p) => p.id) }, publish);
      if (r && !r.ok) toast.error(r.error);
      else {
        toast.success(publish ? "Comparison published" : "Comparison saved");
        router.refresh();
      }
    });

  return (
    <>
      <PageHeader
        title={id ? form.title || "Untitled comparison" : "New comparison"}
        description={id ? `/compare/${form.slug}` : "Compare 2 to 4 products using their verified specifications."}
        actions={
          <>
            {id ? <StatusBadge value={status} /> : null}
            {id && status === "PUBLISHED" ? (
              <Button asChild variant="ghost">
                <Link href={`/compare/${form.slug}`} target="_blank">
                  <ExternalLink /> View
                </Link>
              </Button>
            ) : null}
            <Button variant="outline" disabled={saving} onClick={() => save()}>
              {saving ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
            {status !== "PUBLISHED" ? (
              <Button disabled={saving || form.products.length < 2} onClick={() => save("PUBLISHED")}>
                Save & publish
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled={saving}
                onClick={() =>
                  startSave(async () => {
                    const r = await setComparisonStatusAction(id!, "DRAFT");
                    if (!r.ok) toast.error(r.error);
                    else router.refresh();
                  })
                }
              >
                Unpublish
              </Button>
            )}
          </>
        }
      />
      {id && blockers.length && status !== "PUBLISHED" ? (
        <Alert className="mb-4">
          <AlertTitle>Before publishing</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Products ({form.products.length}/4)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {form.products.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  <StatusBadge value={p.status} />
                  <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => set("products", form.products.filter((x) => x.id !== p.id))}>
                    <Trash2 />
                  </Button>
                </div>
              ))}
              {form.products.length < 4 ? (
                <ProductPicker exclude={form.products.map((p) => p.id)} onPick={(p) => set("products", [...form.products, p])} />
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Content</CardTitle>
              <CardDescription>The spec table is built automatically from verified specifications.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="Title" counter={{ value: form.title.length, max: 150 }}>
                <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Product A vs Product B" />
              </Field>
              <Field label="Slug" hint="Leave blank to generate from the title.">
                <Input value={form.slug} onChange={(e) => set("slug", e.target.value)} />
              </Field>
              <Field label="Summary (Markdown)">
                <Textarea rows={6} value={form.summary} onChange={(e) => set("summary", e.target.value)} />
              </Field>
              <Field label="Which one should you choose? (Markdown)">
                <Textarea rows={6} value={form.verdict} onChange={(e) => set("verdict", e.target.value)} />
              </Field>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">SEO</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="SEO title" counter={{ value: form.seo.metaTitle.length, min: 30, max: 65 }}>
                <Input value={form.seo.metaTitle} onChange={(e) => set("seo", { ...form.seo, metaTitle: e.target.value })} />
              </Field>
              <Field label="Meta description" counter={{ value: form.seo.metaDescription.length, min: 110, max: 160 }}>
                <Textarea rows={3} value={form.seo.metaDescription} onChange={(e) => set("seo", { ...form.seo, metaDescription: e.target.value })} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={form.seo.noindex} onCheckedChange={(v) => set("seo", { ...form.seo, noindex: v })} /> Hide from search engines (noindex)
              </label>
            </CardContent>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">AI draft</CardTitle>
              <CardDescription>Writes a neutral summary and a &quot;choose A if…&quot; verdict from verified data only.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!aiReady ? (
                <p className="text-sm text-muted-foreground">
                  Add an API key in <Link href="/admin/settings/ai" className="underline">AI Settings</Link> to enable this.
                </p>
              ) : null}
              <Button
                className="w-full"
                disabled={!aiReady || generating || form.products.length < 2}
                onClick={() =>
                  startGen(async () => {
                    const r = await generateComparisonAction(form.products.map((p) => p.id));
                    if (!r.ok) return void toast.error(r.error);
                    const g = r.data!;
                    setForm((f) => ({
                      ...f,
                      title: f.title || g.title,
                      summary: g.summary,
                      verdict: g.verdict,
                      seo: { ...f.seo, metaTitle: g.metaTitle, metaDescription: g.metaDescription },
                    }));
                    setWarnings(g.warnings);
                    toast.success("Draft generated. Review it, then save.");
                  })
                }
              >
                {generating ? <Loader2 className="animate-spin" /> : <Sparkles />} Generate draft
              </Button>
              {warnings.length ? (
                <ul className="list-disc pl-5 text-xs text-amber-700">
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
          {id ? (
            <Button
              variant="ghost"
              className="w-full text-red-600"
              onClick={() => {
                if (confirm("Delete this comparison permanently?")) void deleteComparisonAction(id);
              }}
            >
              <Trash2 /> Delete comparison
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
