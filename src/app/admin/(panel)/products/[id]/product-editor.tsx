"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Field, LinesField, TextField } from "@/components/admin/form-fields";
import { ScoreBadge, StatusBadge } from "@/components/admin/status-badge";
import { useAdminFetch } from "@/components/admin/csrf";
import type { ProductInput } from "@/lib/products/schema";
import type { SeoReport } from "@/lib/seo/score";
import { formatDateTime } from "@/lib/format";
import { saveProductAction } from "../actions";
import { planSeoFixes, type AutofixResult } from "@/lib/seo/autofix";
import { accentPalette, NEUTRAL_ACCENT } from "@/lib/color";
import { pickAccentFromImage } from "@/components/admin/accent";

type FormState = Omit<ProductInput, "images" | "specifications"> & {
  images: { id?: string; url: string; alt: string; isPrimary: boolean; source: "AMAZON_API" | "MANUAL_URL" | "UPLOAD" }[];
  specifications: { name: string; value: string; group: string; source: "CREATORS_API" | "MANUAL"; verified: boolean }[];
};

export type EditorProduct = {
  id: string;
  asin: string;
  marketplace: string;
  completeness: string;
  dataSource: string;
  missingFields: string[];
  apiFetchedAt: string | null;
  priceDisplay: string | null;
  offerFetchedAt: string | null;
  availabilityText: string | null;
  sourceFeatures: string[];
  seoReport: SeoReport | null;
  seoScore: number | null;
  clicks: number;
  publishedAt: string | null;
  importJobs: { id: string; status: string; createdAt: string; error: string | null; warnings: string[] }[];
  aiJobs: { id: string; kind: string; sections: string[]; status: string; model: string | null; createdAt: string; error: string | null }[];
  form: FormState;
  canSeeLinks: boolean;
  myntra: { status: string; note: string | null } | null;
  flipkart: {
    status: string;
    note: string | null;
    affid: string | null;
    pid: string | null;
    priceDisplay: string | null;
    mrpDisplay: string | null;
    inStock: boolean | null;
    offerFetchedAt: string | null;
  } | null;
  linkStatus: Record<string, { status: string; note: string | null; tag: string | null; owner: string | null }>;
};

type Section =
  | "titles"
  | "shortDescription"
  | "overview"
  | "highlights"
  | "benefits"
  | "useCases"
  | "prosCons"
  | "faqs"
  | "relatedSearchTerms"
  | "imageAlt"
  | "taxonomy"
  | "seo";

export function ProductEditor({
  product,
  categories,
  aiConfigured,
}: {
  product: EditorProduct;
  categories: { id: string; name: string; parentId: string | null }[];
  aiConfigured: boolean;
}) {
  const [form, setForm] = useState<FormState>(product.form);
  const [saving, startSave] = useTransition();
  const [regenerating, setRegenerating] = useState<Section | "all" | null>(null);
  const router = useRouter();
  const adminFetch = useAdminFetch();
  const [fixResult, setFixResult] = useState<AutofixResult | null>(null);
  const [pickingAccent, setPickingAccent] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setSeo = <K extends keyof FormState["seo"]>(key: K, value: FormState["seo"][K]) =>
    setForm((f) => ({ ...f, seo: { ...f.seo, [key]: value } }));

  const categoryOptions = useMemo(() => {
    const byParent = new Map<string | null, typeof categories>();
    for (const c of categories) byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c]);
    const out: { id: string; label: string }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const c of byParent.get(parent) ?? []) {
        out.push({ id: c.id, label: `${"— ".repeat(depth)}${c.name}` });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [categories]);

  const save = (status?: FormState["status"]) => {
    const payload = { ...form, status: status ?? form.status };
    startSave(async () => {
      const res = await saveProductAction(product.id, payload);
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        if (status) set("status", status);
      } else toast.error(res.error, { duration: 8000 });
      router.refresh();
    });
  };

  const regenerate = async (sections: Section[] | "all") => {
    setRegenerating(sections === "all" ? "all" : sections[0]);
    try {
      const res = await adminFetch<{ ok: boolean; values: Partial<FormState>; warnings: string[] }>(
        `/api/admin/products/${product.id}/regenerate`,
        { method: "POST", json: { sections, current: form } },
      );
      setForm((f) => ({
        ...f,
        ...res.values,
        seo: { ...f.seo, ...(res.values.seo ?? {}) },
        images: res.values.images ?? f.images,
      }));
      if (res.warnings?.length) toast.warning(res.warnings.join(" "), { duration: 10000 });
      toast.success("New content generated. Review it, then save.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRegenerating(null);
    }
  };

  const regenButton = (section: Section) =>
    aiConfigured ? (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        disabled={!!regenerating}
        onClick={() => regenerate([section])}
        title="Regenerate this section with AI"
      >
        {regenerating === section ? <Loader2 className="animate-spin" /> : <Sparkles />} Regenerate
      </Button>
    ) : null;

  const report = product.seoReport;

  /** Applies the safe SEO fixes to the form. Nothing is saved until the admin clicks Save. */
  const fixSeo = () => {
    const result = planSeoFixes({
      title: form.title,
      slug: form.slug,
      brand: form.brand || null,
      model: form.model || null,
      categoryName: categories.find((c) => c.id === form.primaryCategoryId)?.name ?? null,
      shortDescription: form.shortDescription || null,
      overview: form.overview || null,
      specs: form.specifications.filter((x) => x.verified),
      images: form.images.map((i) => ({ url: i.url, alt: i.alt })),
      faqsCount: form.faqs.length,
      highlightsCount: form.highlights.length,
      prosCount: form.pros.length,
      consCount: form.cons.length,
      seo: {
        metaTitle: form.seo.metaTitle || null,
        metaDescription: form.seo.metaDescription || null,
        ogTitle: form.seo.ogTitle || null,
        ogDescription: form.seo.ogDescription || null,
      },
    });
    const { patch } = result;
    setForm((f) => ({
      ...f,
      ...(patch.slug ? { slug: patch.slug } : {}),
      ...(patch.overview ? { overview: patch.overview } : {}),
      images: patch.images ? f.images.map((img, i) => ({ ...img, alt: patch.images![i]?.alt ?? img.alt })) : f.images,
      seo: {
        ...f.seo,
        ...Object.fromEntries(Object.entries(patch.seo).filter(([, v]) => v != null)),
      },
    }));
    setFixResult(result);
    if (result.changes.length) toast.success(`${result.changes.length} SEO fix(es) applied. Review them, then click Save.`);
    else toast.info("No automatic fixes needed. See the content suggestions below.");
  };

  const pickAccent = async () => {
    setPickingAccent(true);
    try {
      const color = await pickAccentFromImage(product.id);
      set("accentColor", color ?? NEUTRAL_ACCENT);
      toast.success(color ? "Accent color picked from the product image. Save to keep it." : "The product is black, white or grey, so a neutral slate accent was used. Save to keep it.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPickingAccent(false);
    }
  };
  const accent = accentPalette(form.accentColor);

  const otherStore = product.marketplace === "FLIPKART" ? "Flipkart" : product.marketplace === "MYNTRA" ? "Myntra" : null;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Link href="/admin/products" className="hover:underline">
              Products
            </Link>
            <span>/</span>
            <span>{product.asin}</span>
            <StatusBadge value={form.status} />
            <StatusBadge value={product.completeness} />
            <Badge variant="outline">{product.dataSource === "CREATORS_API" ? "Amazon API data" : otherStore ? `Imported from ${otherStore}` : "Manual data"}</Badge>
          </div>
          <h1 className="mt-1 line-clamp-2 text-xl font-semibold tracking-tight">{form.title || "Untitled product"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {aiConfigured ? (
            <Button variant="outline" disabled={!!regenerating || saving} onClick={() => regenerate("all")}>
              {regenerating === "all" ? <Loader2 className="animate-spin" /> : <Sparkles />} Regenerate all content
            </Button>
          ) : null}
          <Button variant="outline" asChild>
            <Link href={`/admin/products/${product.id}/preview`} target="_blank">
              <ExternalLink /> Preview
            </Link>
          </Button>
          <Button variant="outline" disabled={saving} onClick={() => save()}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
          {form.status !== "PUBLISHED" ? (
            <Button disabled={saving} onClick={() => save("PUBLISHED")}>
              <CheckCircle2 /> Save & publish
            </Button>
          ) : (
            <Button variant="secondary" disabled={saving} onClick={() => save("DRAFT")}>
              Unpublish
            </Button>
          )}
        </div>
      </div>

      {product.missingFields.length ? (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle />
          <AlertTitle>Incomplete product data</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 list-disc pl-4">
              {product.missingFields.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      {!aiConfigured ? (
        <Alert>
          <Sparkles />
          <AlertDescription>
            AI generation is off until an API key is added in{" "}
            <Link className="underline" href="/admin/settings/ai">
              AI Settings
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Tabs defaultValue="content" className="min-w-0">
          <TabsList className="flex h-auto flex-wrap">
            <TabsTrigger value="content">Content</TabsTrigger>
            <TabsTrigger value="data">Product data</TabsTrigger>
            <TabsTrigger value="media">Images</TabsTrigger>
            <TabsTrigger value="links">Affiliate links</TabsTrigger>
            <TabsTrigger value="seo">SEO</TabsTrigger>
            <TabsTrigger value="organize">Categories & tags</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>

          {/* CONTENT */}
          <TabsContent value="content" className="space-y-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-base">Title & introduction</CardTitle>
                {regenButton("titles")}
              </CardHeader>
              <CardContent className="space-y-4">
                <TextField id="title" label="Product title (H1)" value={form.title} onChange={(e) => set("title", e.target.value)} counterMax={120} />
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="short">Short description</Label>
                    {regenButton("shortDescription")}
                  </div>
                  <Textarea id="short" rows={3} value={form.shortDescription ?? ""} onChange={(e) => set("shortDescription", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="overview">Detailed overview (Markdown, use ## for subheadings)</Label>
                    {regenButton("overview")}
                  </div>
                  <Textarea id="overview" rows={14} value={form.overview ?? ""} onChange={(e) => set("overview", e.target.value)} className="font-mono text-sm" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Highlights, benefits & use cases</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <LinesField label="Key highlights" value={form.highlights} onChange={(v) => set("highlights", v)} action={regenButton("highlights")} />
                <LinesField label="Benefits" value={form.benefits} onChange={(v) => set("benefits", v)} action={regenButton("benefits")} />
                <LinesField label="Best use cases" value={form.useCases} onChange={(v) => set("useCases", v)} action={regenButton("useCases")} />
                <LinesField
                  label="Related search terms"
                  value={form.relatedSearchTerms}
                  onChange={(v) => set("relatedSearchTerms", v)}
                  action={regenButton("relatedSearchTerms")}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Pros & cons</CardTitle>
                  <CardDescription>Only include points supported by verified specifications or features.</CardDescription>
                </div>
                {regenButton("prosCons")}
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <LinesField label="Pros" value={form.pros} onChange={(v) => set("pros", v)} />
                <LinesField label="Cons" value={form.cons} onChange={(v) => set("cons", v)} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-base">FAQs</CardTitle>
                <div className="flex gap-1">
                  {regenButton("faqs")}
                  <Button type="button" size="xs" variant="outline" onClick={() => set("faqs", [...form.faqs, { question: "", answer: "" }])}>
                    <Plus /> Add
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {form.faqs.length === 0 ? <p className="text-sm text-muted-foreground">No FAQs yet.</p> : null}
                {form.faqs.map((f, i) => (
                  <div key={i} className="space-y-2 rounded-md border p-3">
                    <div className="flex gap-2">
                      <Input
                        placeholder="Question"
                        value={f.question}
                        onChange={(e) => set("faqs", form.faqs.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))}
                      />
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove FAQ" onClick={() => set("faqs", form.faqs.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </div>
                    <Textarea
                      rows={2}
                      placeholder="Answer"
                      value={f.answer}
                      onChange={(e) => set("faqs", form.faqs.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))}
                    />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Editorial note</CardTitle>
                <CardDescription>Optional note shown as editor commentary (clearly labelled as opinion).</CardDescription>
              </CardHeader>
              <CardContent>
                <Textarea rows={3} value={form.editorialNote ?? ""} onChange={(e) => set("editorialNote", e.target.value)} />
              </CardContent>
            </Card>
          </TabsContent>

          {/* PRODUCT DATA */}
          <TabsContent value="data" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Verified product facts</CardTitle>
                <CardDescription>
                  {product.dataSource === "CREATORS_API"
                    ? `Retrieved from the Amazon Creators API ${product.apiFetchedAt ? `on ${formatDateTime(product.apiFetchedAt)}` : ""}.`
                    : "Entered manually. Only enter facts you have verified from Amazon or the manufacturer."}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-3">
                <TextField id="brand" label="Brand" value={form.brand ?? ""} onChange={(e) => set("brand", e.target.value)} />
                <TextField id="manufacturer" label="Manufacturer" value={form.manufacturer ?? ""} onChange={(e) => set("manufacturer", e.target.value)} />
                <TextField id="model" label="Model" value={form.model ?? ""} onChange={(e) => set("model", e.target.value)} />
                <TextField
                  id="sourceTitle"
                  className="md:col-span-3"
                  label="Original Amazon title (reference only, not displayed)"
                  value={form.sourceTitle ?? ""}
                  disabled={product.dataSource === "CREATORS_API"}
                  onChange={(e) => set("sourceTitle", e.target.value)}
                />
              </CardContent>
            </Card>
            {product.sourceFeatures.length ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Amazon feature bullets (reference)</CardTitle>
                  <CardDescription>Used as verified input for AI. Not displayed verbatim on the site.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {product.sourceFeatures.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : null}
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Specifications</CardTitle>
                  <CardDescription>Only verified specifications are shown on the site. AI never adds specifications.</CardDescription>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => set("specifications", [...form.specifications, { name: "", value: "", group: "", source: "MANUAL", verified: false }])}
                >
                  <Plus /> Add
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {form.specifications.length === 0 ? <p className="text-sm text-muted-foreground">No specifications.</p> : null}
                {form.specifications.map((s, i) => {
                  const locked = s.source === "CREATORS_API";
                  const upd = (patch: Partial<typeof s>) => set("specifications", form.specifications.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  return (
                    <div key={i} className="grid grid-cols-[1fr_1.5fr_auto_auto] items-center gap-2">
                      <Input placeholder="Name" value={s.name} disabled={locked} onChange={(e) => upd({ name: e.target.value })} />
                      <Input placeholder="Value" value={s.value} disabled={locked} onChange={(e) => upd({ value: e.target.value })} />
                      {locked ? (
                        <Badge variant="secondary" className="whitespace-nowrap">
                          Amazon API
                        </Badge>
                      ) : (
                        <label className="flex items-center gap-1.5 whitespace-nowrap text-xs">
                          <Checkbox checked={s.verified} onCheckedChange={(v) => upd({ verified: !!v })} /> Verified
                        </label>
                      )}
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => set("specifications", form.specifications.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </TabsContent>

          {/* IMAGES */}
          <TabsContent value="media" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Page accent color</CardTitle>
                <CardDescription>
                  Tints the product page (hero background, headings, highlights) to match the product. Buy buttons keep their store colors on every page.
                  Save the product images first, then pick.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    aria-label="Accent color"
                    value={form.accentColor || accent.base}
                    onChange={(e) => set("accentColor", e.target.value)}
                    className="h-9 w-14 cursor-pointer rounded border bg-transparent p-0.5"
                  />
                  <Input className="w-28 font-mono" value={form.accentColor} placeholder="Default" onChange={(e) => set("accentColor", e.target.value.trim())} />
                  <Button type="button" size="sm" variant="outline" disabled={pickingAccent || form.images.length === 0} onClick={pickAccent}>
                    {pickingAccent ? <Loader2 className="animate-spin" /> : <Palette />} Pick from product image
                  </Button>
                  {form.accentColor ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => set("accentColor", "")}>
                      Use site default
                    </Button>
                  ) : null}
                </div>
                <div className="overflow-hidden rounded-lg border" style={{ background: `linear-gradient(135deg, ${accent.soft}, #ffffff 70%)`, borderColor: accent.border }}>
                  <div className="flex items-center gap-3 p-3">
                    <span className="size-3 rounded-full" style={{ background: accent.base }} />
                    <span className="text-sm font-semibold" style={{ color: accent.ink }}>
                      Preview: {form.brand || "Brand"} heading
                    </span>
                    <span className="ml-auto rounded-full px-2 py-0.5 text-xs" style={{ background: accent.tint, color: accent.ink }}>
                      Highlight chip
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Images</CardTitle>
                  <CardDescription>
                    Amazon images are hotlinked from Amazon (they may not be stored). Manual images must be https URLs you are licensed to use.
                  </CardDescription>
                </div>
                <div className="flex gap-1">
                  {regenButton("imageAlt")}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const url = window.prompt("Image URL (https://…)");
                      if (url) set("images", [...form.images, { url: url.trim(), alt: "", isPrimary: form.images.length === 0, source: "MANUAL_URL" }]);
                    }}
                  >
                    <Plus /> Add image URL
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {form.images.length === 0 ? <p className="text-sm text-muted-foreground">No images.</p> : null}
                {form.images.map((img, i) => {
                  const upd = (patch: Partial<typeof img>) => set("images", form.images.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  const move = (d: number) => {
                    const arr = [...form.images];
                    const [it] = arr.splice(i, 1);
                    arr.splice(i + d, 0, it);
                    set("images", arr);
                  };
                  return (
                    <div key={`${img.url}-${i}`} className="flex gap-3 rounded-md border p-2">
                      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded bg-white">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.url} alt={img.alt} className="max-h-full max-w-full object-contain" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="truncate text-xs text-muted-foreground">
                          {img.source === "AMAZON_API" ? "Amazon API · " : ""}
                          {img.url}
                        </div>
                        <Input placeholder="Alt text (describe the image)" value={img.alt} onChange={(e) => upd({ alt: e.target.value })} />
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1.5 text-xs">
                            <input
                              type="radio"
                              name="primary-image"
                              checked={img.isPrimary}
                              onChange={() => set("images", form.images.map((x, j) => ({ ...x, isPrimary: j === i })))}
                            />
                            Primary
                          </label>
                          <Button type="button" variant="ghost" size="icon-xs" disabled={i === 0} onClick={() => move(-1)} aria-label="Move up">
                            <ArrowUp />
                          </Button>
                          <Button type="button" variant="ghost" size="icon-xs" disabled={i === form.images.length - 1} onClick={() => move(1)} aria-label="Move down">
                            <ArrowDown />
                          </Button>
                          <Button type="button" variant="ghost" size="icon-xs" onClick={() => set("images", form.images.filter((_, j) => j !== i))} aria-label="Remove">
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </TabsContent>

          {/* LINKS */}
          <TabsContent value="links" className="space-y-4">
            {!product.canSeeLinks ? (
              <Card>
                <CardContent className="pt-6 text-sm text-muted-foreground">Affiliate links are managed by the site admin.</CardContent>
              </Card>
            ) : (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">Affiliate links</CardTitle>
                  <CardDescription>
                    The primary link powers the &ldquo;Check Price on Amazon&rdquo; button. Links are used exactly as entered; tracking tags are never changed.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => set("affiliateLinks", [...form.affiliateLinks, { url: "", isPrimary: form.affiliateLinks.length === 0 }])}
                >
                  <Plus /> Add link
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {form.affiliateLinks.length === 0 ? <p className="text-sm text-muted-foreground">No affiliate links yet.</p> : null}
                {form.affiliateLinks.map((l, i) => {
                  const st = l.id ? product.linkStatus[l.id] : undefined;
                  let tag: string | null = null;
                  try {
                    tag = new URL(l.url).searchParams.get("tag");
                  } catch {
                    /* ignore */
                  }
                  return (
                    <div key={l.id ?? i} className="space-y-2 rounded-md border p-3">
                      <div className="flex gap-2">
                        <Input
                          value={l.url}
                          placeholder="https://www.amazon.in/dp/ASIN?tag=yourtag-21"
                          onChange={(e) => set("affiliateLinks", form.affiliateLinks.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
                        />
                        <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => set("affiliateLinks", form.affiliateLinks.filter((_, j) => j !== i))}>
                          <Trash2 />
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name="primary-link"
                            checked={l.isPrimary}
                            onChange={() => set("affiliateLinks", form.affiliateLinks.map((x, j) => ({ ...x, isPrimary: j === i })))}
                          />
                          Primary
                        </label>
                        <span>
                          Tag: {tag || st?.tag ? <code>{tag || st?.tag}</code> : <span className="text-amber-700">none detected</span>}
                          {st?.owner ? <span className="ml-1 text-muted-foreground">({st.owner})</span> : st?.tag ? <span className="ml-1 text-amber-700">(unknown owner)</span> : null}
                        </span>
                        {st ? <StatusBadge value={st.status} /> : null}
                        {st?.note ? <span className="text-muted-foreground">{st.note}</span> : null}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
            )}
            {product.canSeeLinks ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Flipkart link</CardTitle>
                  <CardDescription>
                    Optional. Paste the Flipkart page for the same product (the link with <code>?pid=</code>). Visitors then see a
                    &ldquo;Check Price on Flipkart&rdquo; button and an Amazon vs Flipkart price comparison. It earns through
                    Cuelinks or your own Flipkart affiliate ID, whichever is set up.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Input
                    value={form.flipkartUrl}
                    placeholder="https://www.flipkart.com/product-name/p/itm...?pid=XXXXXXXXXXXXXXXX"
                    onChange={(e) => set("flipkartUrl", e.target.value)}
                  />
                  {product.flipkart ? (
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span>
                        affid: {product.flipkart.affid ? <code>{product.flipkart.affid}</code> : <span className="text-amber-700">none</span>}
                      </span>
                      <StatusBadge value={product.flipkart.status} />
                      {product.flipkart.note ? <span className="text-muted-foreground">{product.flipkart.note}</span> : null}
                      <span>
                        Price:{" "}
                        {product.flipkart.priceDisplay && product.flipkart.offerFetchedAt
                          ? `${product.flipkart.priceDisplay}${product.flipkart.mrpDisplay ? ` (MRP ${product.flipkart.mrpDisplay})` : ""}${product.flipkart.inStock === false ? ", out of stock" : ""}, fetched ${formatDateTime(product.flipkart.offerFetchedAt)}`
                          : "not fetched yet"}
                      </span>
                    </div>
                  ) : null}
                  {product.flipkart?.pid ? <FlipkartPriceButton productId={product.id} /> : null}
                  <p className="text-xs text-muted-foreground">
                    Prices come only from the Flipkart Affiliate API (set it up in Flipkart Settings) and are refreshed automatically. Save the product after
                    changing the link.
                  </p>
                </CardContent>
              </Card>
            ) : null}
            {product.canSeeLinks ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Myntra link</CardTitle>
                  <CardDescription>
                    Optional. Paste the Myntra page for the same product. Visitors then see a &ldquo;Check Price on Myntra&rdquo; button. It earns through
                    Cuelinks, or your own Myntra link parameters (see Myntra Settings).
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Input
                    value={form.myntraUrl}
                    aria-label="Myntra link"
                    placeholder="https://www.myntra.com/tshirts/brand/product-name/12345678/buy"
                    onChange={(e) => set("myntraUrl", e.target.value)}
                  />
                  {product.myntra ? (
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <StatusBadge value={product.myntra.status} />
                      {product.myntra.note ? <span className="text-muted-foreground">{product.myntra.note}</span> : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </TabsContent>

          {/* SEO */}
          <TabsContent value="seo" className="space-y-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-base">Search & social metadata</CardTitle>
                {regenButton("seo")}
              </CardHeader>
              <CardContent className="grid gap-4">
                <TextField id="slug" label="URL slug" value={form.slug} onChange={(e) => set("slug", e.target.value)} hint={`/product/${form.slug}`} />
                <TextField id="metaTitle" label="SEO title" value={form.seo.metaTitle ?? ""} onChange={(e) => setSeo("metaTitle", e.target.value)} counterMax={60} />
                <Field label="Meta description" counter={{ value: (form.seo.metaDescription ?? "").length, min: 70, max: 160 }}>
                  <Textarea rows={3} value={form.seo.metaDescription ?? ""} onChange={(e) => setSeo("metaDescription", e.target.value)} />
                </Field>
                <div className="grid gap-4 md:grid-cols-2">
                  <TextField id="focus" label="Focus keyword" value={form.seo.focusKeyword ?? ""} onChange={(e) => setSeo("focusKeyword", e.target.value)} />
                  <TextField
                    id="canonical"
                    label="Canonical URL override"
                    value={form.seo.canonicalUrl ?? ""}
                    placeholder="Leave empty to use this page's URL"
                    onChange={(e) => setSeo("canonicalUrl", e.target.value)}
                  />
                  <TextField id="ogTitle" label="Open Graph title" value={form.seo.ogTitle ?? ""} onChange={(e) => setSeo("ogTitle", e.target.value)} counterMax={70} />
                  <TextField id="ogImage" label="Open Graph image URL" value={form.seo.ogImage ?? ""} placeholder="Defaults to the primary image" onChange={(e) => setSeo("ogImage", e.target.value)} />
                </div>
                <Field label="Open Graph description" counter={{ value: (form.seo.ogDescription ?? "").length, max: 200 }}>
                  <Textarea rows={2} value={form.seo.ogDescription ?? ""} onChange={(e) => setSeo("ogDescription", e.target.value)} />
                </Field>
                <LinesField label="Keywords" value={form.seo.keywords} onChange={(v) => setSeo("keywords", v)} rows={3} />
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={form.seo.noindex} onCheckedChange={(v) => setSeo("noindex", v)} />
                  Hide from search engines (noindex)
                </label>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ORGANIZE */}
          <TabsContent value="organize" className="space-y-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-base">Categories & tags</CardTitle>
                {regenButton("taxonomy")}
              </CardHeader>
              <CardContent className="space-y-4">
                <Field label="Primary category">
                  <select
                    className="h-9 w-full rounded-lg border bg-background px-2 text-sm"
                    value={form.primaryCategoryId ?? ""}
                    onChange={(e) => set("primaryCategoryId", e.target.value)}
                  >
                    <option value="">— None —</option>
                    {categoryOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Additional categories">
                  <div className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
                    {categoryOptions.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={form.categoryIds.includes(c.id)}
                          onCheckedChange={(v) =>
                            set("categoryIds", v ? [...form.categoryIds, c.id] : form.categoryIds.filter((x) => x !== c.id))
                          }
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </Field>
                <LinesField label="Tags" value={form.tags} onChange={(v) => set("tags", v)} rows={3} />
                <div className="flex flex-wrap gap-6">
                  {(
                    [
                      ["isFeatured", "Featured"],
                      ["isTrending", "Trending"],
                      ["isRecommended", "Editor's pick"],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="flex items-center gap-2 text-sm">
                      <Switch checked={form[k]} onCheckedChange={(v) => set(k, v)} /> {label}
                    </label>
                  ))}
                </div>
                <Field label="Content language">
                  <select className="h-9 rounded-lg border bg-background px-2 text-sm" value={form.language} onChange={(e) => set("language", e.target.value as "en" | "hi")}>
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                  </select>
                </Field>
              </CardContent>
            </Card>
          </TabsContent>

          {/* HISTORY */}
          <TabsContent value="history" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Import history</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {product.importJobs.length === 0 ? <p className="text-muted-foreground">No import jobs.</p> : null}
                {product.importJobs.map((j) => (
                  <div key={j.id} className="flex flex-wrap items-center gap-2 border-b pb-2 last:border-0">
                    <StatusBadge value={j.status} />
                    <span>{formatDateTime(j.createdAt)}</span>
                    <Link href={`/admin/import-history/${j.id}`} className="text-primary underline">
                      details
                    </Link>
                    {j.error ? <span className="text-destructive">{j.error}</span> : null}
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">AI generation history</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {product.aiJobs.length === 0 ? <p className="text-muted-foreground">No AI jobs.</p> : null}
                {product.aiJobs.map((j) => (
                  <div key={j.id} className="flex flex-wrap items-center gap-2 border-b pb-2 last:border-0">
                    <StatusBadge value={j.status} />
                    <span>{formatDateTime(j.createdAt)}</span>
                    <span className="text-muted-foreground">
                      {j.kind}
                      {j.sections.length ? ` (${j.sections.join(", ")})` : ""} · {j.model ?? ""}
                    </span>
                    {j.error ? <span className="text-destructive">{j.error}</span> : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Sidebar */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-base">SEO score</CardTitle>
              <ScoreBadge score={product.seoScore} />
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {!report ? (
                <p className="text-muted-foreground">Save the product to run SEO validation.</p>
              ) : report.issues.length === 0 ? (
                <p className="text-emerald-700">No issues found.</p>
              ) : (
                <ul className="space-y-1.5">
                  {report.issues.map((iss, i) => (
                    <li key={i} className="flex gap-2">
                      <span
                        className={
                          iss.severity === "error" ? "text-red-600" : iss.severity === "warning" ? "text-amber-600" : "text-muted-foreground"
                        }
                      >
                        ●
                      </span>
                      <span>{iss.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" size="sm" className="mt-2 w-full" onClick={fixSeo}>
                <Wand2 /> Fix SEO automatically
              </Button>
              {fixResult ? (
                <div className="space-y-2 rounded-md border bg-muted/30 p-2 text-xs">
                  {fixResult.changes.length ? (
                    <>
                      <div className="font-medium">Applied (not saved yet):</div>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {fixResult.changes.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <div>No metadata, alt text, heading or slug fixes were needed.</div>
                  )}
                  {fixResult.advice.length ? (
                    <>
                      <div className="pt-1 font-medium">Needs writing:</div>
                      <ul className="space-y-1">
                        {fixResult.advice.map((a) => (
                          <li key={a.code} className="flex items-center justify-between gap-2">
                            <span>{a.message}</span>
                            {a.section && aiConfigured ? (
                              <Button type="button" size="xs" variant="ghost" disabled={!!regenerating} onClick={() => regenerate([a.section!])}>
                                {regenerating === a.section ? <Loader2 className="animate-spin" /> : <Sparkles />} Write
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      {aiConfigured && fixResult.advice.filter((a) => a.section).length > 1 ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="w-full"
                          disabled={!!regenerating}
                          onClick={() => regenerate([...new Set(fixResult.advice.flatMap((a) => (a.section ? [a.section] : [])))])}
                        >
                          <Sparkles /> Write all missing content with AI
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  <div className="text-muted-foreground">Click Save to store the fixes and update the score.</div>
                </div>
              ) : null}
              <p className="pt-2 text-xs text-muted-foreground">Scores guide editing quality. They do not guarantee indexing or rankings.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{otherStore ? "Store data" : "Amazon data"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>
                {otherStore ? `${otherStore} product id` : "ASIN"}: <code>{product.asin}</code> · {product.marketplace}
              </div>
              <div>Last API fetch: {product.apiFetchedAt ? formatDateTime(product.apiFetchedAt) : "never"}</div>
              {product.priceDisplay ? (
                <div>
                  Price: {product.priceDisplay} (as of {formatDateTime(product.offerFetchedAt)})
                </div>
              ) : (
                <div className="text-muted-foreground">No price data (hidden on the site).</div>
              )}
              {product.availabilityText ? <div>Availability: {product.availabilityText}</div> : null}
              {product.marketplace === "MYNTRA" ? (
                <p className="text-xs text-muted-foreground">Imported from Myntra. Add an Amazon or Flipkart link on the Affiliate links tab if they sell it too.</p>
              ) : product.marketplace === "FLIPKART" ? (
                <p className="text-xs text-muted-foreground">Imported from Flipkart. Its Flipkart price is on the Affiliate links tab; add an Amazon link there to compare prices.</p>
              ) : (
                <RefreshButton productId={product.id} />
              )}
              <div className="pt-2">Affiliate clicks: {product.clicks}</div>
              {product.publishedAt ? <div>Published: {formatDateTime(product.publishedAt)}</div> : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function RefreshButton({ productId }: { productId: string }) {
  const adminFetch = useAdminFetch();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="mt-2"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await adminFetch<{ message: string }>(`/api/admin/products/${productId}/refresh`, { method: "POST", json: {} });
          toast.success(res.message);
          router.refresh();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Refresh from Amazon API
    </Button>
  );
}

function FlipkartPriceButton({ productId }: { productId: string }) {
  const adminFetch = useAdminFetch();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await adminFetch<{ message: string }>(`/api/admin/products/${productId}/flipkart`, { method: "POST", json: {} });
          toast.success(res.message);
          router.refresh();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Fetch Flipkart price now
    </Button>
  );
}
