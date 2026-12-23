"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Sparkles, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { useAdminFetch } from "@/components/admin/csrf";
import { ProductPicker } from "@/components/admin/product-picker";
import { FaqEditor, type FaqItem } from "@/components/admin/faq-editor";
import { Field } from "@/components/admin/form-fields";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { GuideGenerated } from "@/lib/ai/guide-content";
import type { GuideGeneration } from "@/lib/content/guide-generation";
import type { PickerProduct } from "../../editorial-actions";
import { createGuideDraftAction, deleteGuideAction, generateGuideAction, saveGuideAction, setGuideStatusAction } from "../../editorial-actions";

export type GuideEditorValue = {
  title: string;
  slug: string;
  kind: "BUYING" | "GIFT";
  giftType: "RECIPIENT" | "OCCASION" | "INTEREST" | null;
  language: "en" | "hi";
  categoryId: string | null;
  heroImage: string;
  intro: string;
  howToChoose: string;
  body: string;
  faqs: FaqItem[];
  items: { productId: string; label: string; summary: string; product: PickerProduct }[];
  seo: { metaTitle: string; metaDescription: string; noindex: boolean };
};

const selectCls = "h-9 w-full rounded-lg border bg-background px-2 text-sm";

export function GuideEditor({
  generation,
  id,
  status,
  initial,
  categories,
  aiReady,
  mayImport,
  seoScore,
  seoIssues,
  blockers,
}: {
  /** AI text for this guide that is being written or was not saved yet. */
  generation: GuideGeneration;
  id: string | null;
  status: string;
  initial: GuideEditorValue;
  categories: { id: string; name: string; parentId: string | null }[];
  aiReady: boolean;
  /** Finding products for a guide imports them, which needs the Products permission. */
  mayImport: boolean;
  seoScore: number | null;
  seoIssues: { message: string }[];
  blockers: string[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [focus, setFocus] = useState("");
  const [saving, startSave] = useTransition();
  // Not a transition: React would hold every link click until the AI is done.
  const [generating, setGenerating] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const set = <K extends keyof GuideEditorValue>(k: K, v: GuideEditorValue[K]) => setForm((f) => ({ ...f, [k]: v }));
  const gift = form.kind === "GIFT";
  const noun = gift ? "gift page" : "guide";
  const publicPath = `${gift ? "/gifts" : "/guides"}/${form.slug}`;

  const payload = () => ({
    ...form,
    items: form.items.map(({ productId, label, summary }) => ({ productId, label, summary })),
    faqs: form.faqs.filter((f) => f.question.trim() && f.answer.trim()),
  });

  const save = (publish?: "PUBLISHED" | "DRAFT") =>
    startSave(async () => {
      const r = await saveGuideAction(id, payload(), publish);
      if (r && !r.ok) toast.error(r.error);
      else {
        toast.success(publish === "PUBLISHED" ? `${gift ? "Gift page" : "Guide"} published` : `${gift ? "Gift page" : "Guide"} saved`);
        router.refresh();
      }
    });

  // AI text arriving in this open editor needs no "waiting for you" notice.
  const [handled, setHandled] = useState(false);
  const writing = generation?.status === "running" && !generating;
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [writing, router]);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const applyText = (g: GuideGenerated, notes: string[]) => {
    setForm((f) => ({
      ...f,
      intro: g.intro,
      howToChoose: g.howToChoose,
      body: g.body,
      faqs: g.faqs,
      items: f.items.map((it) => {
        const m = g.items.find((x) => x.productId === it.productId);
        return m ? { ...it, label: m.label, summary: m.summary } : it;
      }),
      seo: { ...f.seo, metaTitle: g.metaTitle, metaDescription: g.metaDescription },
    }));
    setWarnings(notes);
    setHandled(true);
  };

  const generate = async () => {
    setGenerating(true);
    try {
      let guideId = id;
      if (!guideId) {
        // Saved first, so the text is not lost when this page is left while the AI writes.
        const draft = await createGuideDraftAction(payload());
        if (!draft.ok) {
          toast.error(draft.error);
          return;
        }
        guideId = draft.data!.id;
        set("slug", draft.data!.slug);
      }
      setHandled(true);
      const r = await generateGuideAction({
        guideId,
        title: form.title,
        productIds: form.items.map((i) => i.productId),
        categoryId: form.categoryId,
        focus,
        language: form.language,
        kind: form.kind,
        giftType: form.giftType,
      });
      if (!here.current) return;
      if (!id) router.replace(`/admin/guides/${guideId}`);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      applyText(r.data!, r.data!.warnings);
      toast.success("Draft generated. Review it, then save.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const adminFetch = useAdminFetch();
  const [starting, setStarting] = useState(false);
  /** The server finds the products and writes the guide; Buying Guides shows how far it is. */
  const createFromTitle = async () => {
    setStarting(true);
    try {
      await adminFetch("/api/admin/auto-guides", { method: "POST", json: { action: "title", title: form.title, language: form.language } });
      toast.success("Guide started. You can leave this page.");
      router.push("/admin/guides");
    } catch (e) {
      toast.error((e as Error).message);
      setStarting(false);
    }
  };

  const move = (i: number, d: -1 | 1) => {
    const items = [...form.items];
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    set("items", items);
  };

  return (
    <>
      <PageHeader
        title={id ? form.title || `Untitled ${noun}` : gift ? "New gift idea page" : "New buying guide"}
        description={id ? publicPath : gift ? "Gift pages only list products already imported into your catalogue." : "Type a title and let AI find the products, or choose from the products you already have."}
        actions={
          <>
            {id ? <StatusBadge value={status} /> : null}
            {id && status === "PUBLISHED" ? (
              <Button asChild variant="ghost">
                <Link href={publicPath} target="_blank">
                  <ExternalLink /> View
                </Link>
              </Button>
            ) : null}
            <Button variant="outline" disabled={saving || writing} onClick={() => save()}>
              {saving ? <Loader2 className="animate-spin" /> : null} Save
            </Button>
            {status !== "PUBLISHED" ? (
              <Button disabled={saving || writing || form.items.length < 2} onClick={() => save("PUBLISHED")}>
                Save & publish
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled={saving}
                onClick={() =>
                  startSave(async () => {
                    const r = await setGuideStatusAction(id!, "DRAFT");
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
      {writing ? (
        <Alert className="mb-4">
          <Loader2 className="animate-spin" />
          <AlertTitle>AI is still writing this guide</AlertTitle>
          <AlertDescription>The text appears here when it is ready. You can leave this page.</AlertDescription>
        </Alert>
      ) : null}
      {generation?.status === "ready" && !handled ? (
        <Alert className="mb-4">
          <Sparkles />
          <AlertTitle>AI text is ready but not saved</AlertTitle>
          <AlertDescription>
            <p>Using it replaces the text below. Nothing changes on the site until you save.</p>
            <Button size="sm" className="mt-2" onClick={() => applyText(generation.values, generation.warnings)}>
              Use the AI text
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {generation?.status === "failed" && !handled ? (
        <Alert className="mb-4" variant="destructive">
          <AlertTitle>AI could not write this guide</AlertTitle>
          <AlertDescription>{generation.error}</AlertDescription>
        </Alert>
      ) : null}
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
      <div className={`grid gap-4 xl:grid-cols-[1fr_340px] ${writing ? "opacity-60" : ""}`} inert={writing}>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{gift ? "Gift idea page" : "Guide"}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <Field label="Page type" hint={gift ? "Shown at /gifts/<slug> and on the Gift ideas page." : "Shown at /guides/<slug>."}>
                <select
                  className={selectCls}
                  value={form.kind}
                  onChange={(e) => {
                    const kind = e.target.value as "BUYING" | "GIFT";
                    setForm((f) => ({ ...f, kind, giftType: kind === "GIFT" ? (f.giftType ?? "RECIPIENT") : null }));
                  }}
                >
                  <option value="BUYING">Buying guide</option>
                  <option value="GIFT">Gift idea page</option>
                </select>
              </Field>
              {gift ? (
                <Field label="Gift group">
                  <select className={selectCls} value={form.giftType ?? "RECIPIENT"} onChange={(e) => set("giftType", e.target.value as "RECIPIENT" | "OCCASION" | "INTEREST")}>
                    <option value="RECIPIENT">By recipient (for her, for dad…)</option>
                    <option value="OCCASION">By occasion (birthday, Diwali…)</option>
                    <option value="INTEREST">By interest (tech lovers, fitness…)</option>
                  </select>
                </Field>
              ) : (
                <div className="hidden md:block" />
              )}
              <Field label="Title" className="md:col-span-2" counter={{ value: form.title.length, max: 150 }}>
                <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder={gift ? "e.g. Gift ideas for her" : "e.g. Choosing wireless earbuds for calls and commuting"} />
              </Field>
              {!id && !gift && !form.items.length ? (
                <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm md:col-span-2">
                  <Button type="button" disabled={!aiReady || !mayImport || starting || form.title.trim().length < 5} onClick={createFromTitle}>
                    {starting ? <Loader2 className="animate-spin" /> : <Sparkles />} Find products and create the guide
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    {!aiReady ? (
                      <>
                        Add an AI provider in <Link href="/admin/settings/ai" className="underline">AI Settings</Link> to enable this.
                      </>
                    ) : !mayImport ? (
                      "This also imports products, so you need the Products permission. Ask the site owner."
                    ) : (
                      "Uses only the title and language: finds and imports about 5 fitting products, then writes the whole guide with SEO and saves it as a draft for you to check. Add a budget such as “under 15000” to limit the price. Or fill in the page yourself below."
                    )}
                  </p>
                </div>
              ) : null}
              <Field label="Slug" hint="Leave blank to generate from the title. Changing it adds a 301 redirect.">
                <Input value={form.slug} onChange={(e) => set("slug", e.target.value)} />
              </Field>
              <Field label="Category">
                <select className={selectCls} value={form.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value || null)}>
                  <option value="">None</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? "— " : ""}
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Language">
                <select className={selectCls} value={form.language} onChange={(e) => set("language", e.target.value as "en" | "hi")}>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                </select>
              </Field>
              <Field label="Hero image URL (optional)" hint="https:// only. Use an image you have rights to.">
                <Input value={form.heroImage} onChange={(e) => set("heroImage", e.target.value)} />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Products ({form.items.length})</CardTitle>
              <CardDescription>Only published products are shown on the public {noun}.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {form.items.map((it, i) => (
                <div key={it.productId} className="space-y-2 rounded-md border p-3">
                  <div className="flex items-center gap-2">
                    <span className="w-6 text-sm text-muted-foreground tabular-nums">{i + 1}.</span>
                    <Link href={`/admin/products/${it.productId}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                      {it.product.title}
                    </Link>
                    <StatusBadge value={it.product.status} />
                    <Button type="button" variant="ghost" size="icon" aria-label="Move up" onClick={() => move(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Move down" onClick={() => move(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove product"
                      onClick={() => set("items", form.items.filter((x) => x.productId !== it.productId))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="grid gap-2 md:grid-cols-[220px_1fr]">
                    <Input
                      placeholder={gift ? "Label, e.g. For the home cook" : "Label, e.g. Good fit for long calls"}
                      maxLength={60}
                      value={it.label}
                      onChange={(e) => set("items", form.items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                    />
                    <Input
                      placeholder="One-line summary"
                      value={it.summary}
                      onChange={(e) => set("items", form.items.map((x, j) => (j === i ? { ...x, summary: e.target.value } : x)))}
                    />
                  </div>
                </div>
              ))}
              <ProductPicker
                exclude={form.items.map((i) => i.productId)}
                disabled={form.items.length >= 30}
                onPick={(p) => set("items", [...form.items, { productId: p.id, label: "", summary: "", product: p }])}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Content</CardTitle>
              <CardDescription>Markdown. Use ## for subheadings. Never describe hands-on testing you did not do.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="Introduction">
                <Textarea rows={5} value={form.intro} onChange={(e) => set("intro", e.target.value)} />
              </Field>
              <Field label={gift ? "Gift tips" : "How to choose"} hint={gift ? "How to pick a gift for this person or occasion. Use ## subheadings." : undefined}>
                <Textarea rows={12} value={form.howToChoose} onChange={(e) => set("howToChoose", e.target.value)} />
              </Field>
              <Field label="Product sections">
                <Textarea rows={12} value={form.body} onChange={(e) => set("body", e.target.value)} />
              </Field>
              <FaqEditor value={form.faqs} onChange={(v) => set("faqs", v)} />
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
              <CardDescription>Writes the intro, {gift ? "gift tips" : "how-to-choose"}, product sections, FAQs and SEO fields from the selected products&apos; verified data.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!aiReady ? (
                <p className="text-sm text-muted-foreground">
                  Add an AI provider in <Link href="/admin/settings/ai" className="underline">AI Settings</Link> to enable this.
                </p>
              ) : null}
              <Field label="Focus (optional)" hint="Describe the reader's needs. Prices and budgets are left out because they change.">
                <Input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder={gift ? "e.g. for a mother who loves gardening" : "e.g. for working from home"} />
              </Field>
              <Button className="w-full" disabled={!aiReady || generating || form.items.length < 2} onClick={generate}>
                {generating ? <Loader2 className="animate-spin" /> : <Sparkles />} Generate draft
              </Button>
              {form.items.length < 2 ? <p className="text-xs text-muted-foreground">Add at least 2 products first.</p> : null}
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
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  SEO score <ScoreBadge score={seoScore} />
                </CardTitle>
                <CardDescription>Updated on save. Scores guide quality; they do not guarantee rankings.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {seoIssues.map((s) => (
                    <li key={s.message}>{s.message}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
          {id ? (
            <Button
              variant="ghost"
              className="w-full text-red-600"
              onClick={() => {
                if (confirm(`Delete this ${noun} permanently?`)) void deleteGuideAction(id);
              }}
            >
              <Trash2 /> Delete {noun}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
