"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ChevronDown, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/admin/form-fields";
import { StatusBadge } from "@/components/admin/status-badge";
import { useAdminFetch } from "@/components/admin/csrf";

type Scraped = {
  asin: string | null;
  title: string | null;
  brand: string | null;
  features: string[];
  description: string | null;
  images: string[];
  specs: { name: string; value: string }[];
  breadcrumb: string[];
};

type ScrapeResult =
  | { blocked: true; error: string }
  | {
      blocked?: undefined;
      asin: string;
      marketplace: string;
      productUrl: string;
      store: "Amazon" | "Flipkart" | "Myntra";
      source: "fetched" | "pasted" | "api";
      product: Scraped;
      suggestedCategoryId: string | null;
      existingProduct: { id: string; title: string } | null;
    };

type Draft = {
  title: string;
  brand: string;
  categoryId: string;
  description: string;
  features: string;
  specs: string;
  images: { url: string; keep: boolean }[];
};

type JobView = { id: string; status: string; error: string | null; product: { id: string; title: string; status: string } | null };

const specsToText = (specs: Scraped["specs"]) => specs.map((s) => `${s.name}: ${s.value}`).join("\n");
const textToSpecs = (t: string) =>
  t
    .split("\n")
    .map((line) => {
      const i = line.indexOf(":");
      return i > 0 ? { name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() } : null;
    })
    .filter((s): s is { name: string; value: string } => !!s && !!s.name && !!s.value);

export function ScraperForm({ categories }: { categories: { id: string; name: string }[] }) {
  const adminFetch = useAdminFetch();
  const [input, setInput] = useState("");
  const [html, setHtml] = useState("");
  const [showSource, setShowSource] = useState(false);
  const [scraping, setScraping] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<ScrapeResult, { blocked?: undefined }> | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [job, setJob] = useState<JobView | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const scrape = async () => {
    if (!input.trim() && !html.trim()) {
      toast.error("Paste an Amazon India, Flipkart or Myntra product link (or the page source).");
      return;
    }
    setScraping(true);
    setBlocked(null);
    setResult(null);
    setDraft(null);
    setJob(null);
    try {
      const r = await adminFetch<ScrapeResult>("/api/admin/scraper", { method: "POST", json: { input, html: html.trim() || undefined } });
      if (r.blocked) {
        setBlocked(r.error);
        setShowSource(true);
        return;
      }
      setResult(r);
      setDraft({
        title: r.product.title ?? "",
        brand: r.product.brand ?? "",
        categoryId: r.suggestedCategoryId ?? "",
        description: r.product.description ?? "",
        features: r.product.features.join("\n"),
        specs: specsToText(r.product.specs),
        images: r.product.images.map((url) => ({ url, keep: true })),
      });
      if (!input.trim()) setInput(r.productUrl);
      toast.success(`Read ${r.product.features.length} features, ${r.product.images.length} images, ${r.product.specs.length} specs`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setScraping(false);
    }
  };

  const poll = async (id: string) => {
    for (;;) {
      const j = await adminFetch<JobView>(`/api/admin/import/${id}`);
      setJob(j);
      if (j.status !== "QUEUED" && j.status !== "RUNNING") {
        if (j.status === "FAILED") toast.error(j.error ?? "Import failed");
        else toast.success("Product imported");
        return;
      }
      await new Promise<void>((resolve) => {
        timer.current = setTimeout(resolve, 1500);
      });
    }
  };

  const importProduct = async (mode: "DRAFT" | "PUBLISH") => {
    if (!result || !draft) return;
    setImporting(mode);
    try {
      const images = draft.images.filter((i) => i.keep).map((i) => i.url);
      const res = await adminFetch<{ jobId: string }>("/api/admin/import", {
        method: "POST",
        json: {
          input: result.productUrl,
          mode,
          manual: {
            title: draft.title.slice(0, 250),
            brand: draft.brand.slice(0, 120) || undefined,
            description: draft.description.slice(0, 2000) || undefined,
            features: draft.features.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 20).map((s) => s.slice(0, 500)),
            categoryId: draft.categoryId || undefined,
            imageUrl: images[0] ?? "",
            imageAlt: draft.title.slice(0, 200),
            images: images.slice(0, 10),
            specs: textToSpecs(draft.specs).slice(0, 40).map((s) => ({ name: s.name.slice(0, 80), value: s.value.slice(0, 400) })),
          },
        },
      });
      await poll(res.jobId);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setImporting(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-4 pt-6">
          <label htmlFor="scrape-input" className="text-sm font-medium">
            Amazon India, Flipkart or Myntra product link
          </label>
          <Input
            id="scrape-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !scraping) scrape();
            }}
            placeholder="https://www.amazon.in/dp/B0XXXXXXXX  or  B0XXXXXXXX  or  https://www.flipkart.com/...?pid=...  or  https://www.myntra.com/.../12345678/buy"
            className="h-12 text-base"
            autoFocus
          />
          <div>
            <button type="button" className="flex items-center gap-1 text-sm text-primary" onClick={() => setShowSource((v) => !v)}>
              <ChevronDown className={`size-4 transition-transform ${showSource ? "rotate-180" : ""}`} /> Page source (if the store blocks the server)
            </button>
            {showSource ? (
              <div className="mt-2 space-y-1">
                <Textarea
                  rows={5}
                  value={html}
                  onChange={(e) => setHtml(e.target.value)}
                  placeholder="Open the product on amazon.in, flipkart.com or myntra.com in your browser, press Ctrl+U, then Ctrl+A, Ctrl+C, and paste here."
                  className="font-mono text-xs"
                />
                <p className="text-xs text-muted-foreground">
                  When this box has text, it is read instead of downloading the page{html ? ` (${Math.round(html.length / 1024)} KB pasted)` : ""}.
                </p>
              </div>
            ) : null}
          </div>
          <Button size="lg" onClick={scrape} disabled={scraping}>
            {scraping ? <Loader2 className="animate-spin" /> : <Search />} Scrape details
          </Button>
          {blocked ? (
            <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {blocked}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {result && draft ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Review details · {result.store} {result.asin}</CardTitle>
            <CardDescription>
              {result.source === "pasted" ? "Read from the pasted page source." : result.source === "api" ? "From the Flipkart API." : `Downloaded from ${result.store}.`} Edit anything before importing.
              {result.existingProduct ? (
                <>
                  {" "}
                  This product already exists (
                  <Link href={`/admin/products/${result.existingProduct.id}`} className="underline">
                    {result.existingProduct.title}
                  </Link>
                  ); importing adds images and specs only if it has none.
                </>
              ) : null}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <Field label="Product title" className="md:col-span-2">
              <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </Field>
            <Field label="Brand">
              <Input value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })} />
            </Field>
            <Field label="Category" hint={result.product.breadcrumb.length ? `${result.store}: ${result.product.breadcrumb.join(" › ")}` : undefined}>
              <select
                className="h-9 w-full rounded-lg border bg-background px-2 text-sm"
                value={draft.categoryId}
                onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}
              >
                <option value="">Suggest automatically</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Description" className="md:col-span-2">
              <Textarea rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </Field>
            <Field label="Key features (one per line)" className="md:col-span-2">
              <Textarea rows={6} value={draft.features} onChange={(e) => setDraft({ ...draft, features: e.target.value })} />
            </Field>
            <Field label="Specifications (Name: Value, one per line)" className="md:col-span-2">
              <Textarea rows={6} value={draft.specs} onChange={(e) => setDraft({ ...draft, specs: e.target.value })} className="font-mono text-xs" />
            </Field>
            <div className="md:col-span-2">
              <div className="mb-2 text-sm font-medium">Images (untick to leave out; the first ticked one is the main image)</div>
              {draft.images.length === 0 ? <p className="text-sm text-muted-foreground">No images found.</p> : null}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
                {draft.images.map((img, i) => (
                  <label key={img.url} className={`relative cursor-pointer rounded-md border p-1 ${img.keep ? "" : "opacity-40"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.url} alt="" className="aspect-square w-full object-contain" referrerPolicy="no-referrer" />
                    <input
                      type="checkbox"
                      className="absolute left-1 top-1"
                      checked={img.keep}
                      onChange={() => setDraft({ ...draft, images: draft.images.map((x, j) => (j === i ? { ...x, keep: !x.keep } : x)) })}
                    />
                  </label>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 md:col-span-2">
              <Button size="lg" onClick={() => importProduct("DRAFT")} disabled={!!importing || !draft.title.trim()}>
                {importing === "DRAFT" ? <Loader2 className="animate-spin" /> : null} Import as Draft
              </Button>
              <Button size="lg" variant="secondary" onClick={() => importProduct("PUBLISH")} disabled={!!importing || !draft.title.trim()}>
                {importing === "PUBLISH" ? <Loader2 className="animate-spin" /> : null} Import and Publish
              </Button>
              {job ? (
                <span className="flex items-center gap-2 text-sm">
                  <StatusBadge value={job.status} />
                  {job.product ? (
                    <Link href={`/admin/products/${job.product.id}`} className="underline">
                      Review & edit product
                    </Link>
                  ) : null}
                  {job.status === "FAILED" ? <span className="text-red-600">{job.error}</span> : null}
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
