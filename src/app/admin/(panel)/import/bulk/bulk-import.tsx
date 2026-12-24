"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FileUp, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useKeptState } from "@/components/admin/kept-state";
import { ImportProgress, type ImportItem } from "@/components/admin/import-progress";
import { useAdminFetch } from "@/components/admin/csrf";

const MAX = 100;
const STORAGE_KEY = "bulk-import:last";

/** Pulls Amazon, Flipkart and Myntra links, short links and ASINs out of pasted text or a CSV file. */
export function extractItems(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\r\n,;\t]+/)) {
    const v = raw.trim().replace(/^["']|["']$/g, "").trim();
    if (!v) continue;
    if (/amazon\.|amzn\.(to|in)\/|a\.co\/|flipkart\.com\/|fkrt\.it\/|myntra\.com\/|myntr\.it\//i.test(v) || /^[A-Z0-9]{10}$/i.test(v)) out.push(v);
  }
  return out;
}

export function BulkImport({ defaultMode }: { defaultMode: "DRAFT" | "PUBLISH" }) {
  const adminFetch = useAdminFetch();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"DEFAULT" | "DRAFT" | "PUBLISH">("DEFAULT");
  const [skipExisting, setSkipExisting] = useState(true);
  const [items, setItems] = useKeptState<ImportItem[]>("bulk-import:items", []);
  const [starting, setStarting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const found = useMemo(() => extractItems(text), [text]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) {
      toast.error("That file is too large. Use a CSV or text file under 1 MB.");
      return;
    }
    const list = extractItems(await file.text());
    if (!list.length) {
      toast.error("No Amazon, Flipkart or Myntra links or ASINs found in that file.");
      return;
    }
    setText((t) => [t.trim(), ...list].filter(Boolean).join("\n"));
    toast.success(`${list.length} items added from ${file.name}`);
    if (fileRef.current) fileRef.current.value = "";
  };

  const start = async () => {
    if (!found.length) {
      toast.error("Paste Amazon, Flipkart or Myntra product links or ASINs, one per line.");
      return;
    }
    if (found.length > MAX) {
      toast.error(`You have ${found.length} items. Import at most ${MAX} at a time.`);
      return;
    }
    setStarting(true);
    try {
      const res = await adminFetch<{ results: ImportItem[] }>("/api/admin/import/bulk", { method: "POST", json: { inputs: found, mode, skipExisting } });
      setItems(res.results);
      setText("");
      const q = res.results.filter((r) => r.jobId).length;
      toast.success(q ? `${q} products queued. They are imported one after another.` : "Nothing new to import.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Products to import</CardTitle>
          <CardDescription>
            One per line: product links, affiliate links, amzn.to short links or ASINs. A CSV can have them in any column. Up to {MAX} at a time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"https://www.amazon.in/dp/B0XXXXXXXX\nhttps://amzn.to/xxxxxxx\nB0YYYYYYYY"}
            className="font-mono text-sm"
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className={found.length > MAX ? "font-medium text-red-600" : "text-muted-foreground"}>
              {found.length} item{found.length === 1 ? "" : "s"} found{found.length > MAX ? ` (limit ${MAX})` : ""}
            </span>
            <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <FileUp /> Upload CSV or text file
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              When done
              <select className="h-9 rounded-lg border bg-background px-2 text-sm" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="DEFAULT">Use default ({defaultMode === "PUBLISH" ? "publish when complete" : "save as draft"})</option>
                <option value="DRAFT">Save as drafts</option>
                <option value="PUBLISH">Publish complete products</option>
              </select>
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={skipExisting} onCheckedChange={(v) => setSkipExisting(v === true)} />
              Skip products already on the site
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={start} disabled={starting || !found.length}>
              {starting ? <Loader2 className="animate-spin" /> : <Upload />} Start bulk import
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Products with missing data are always saved as drafts, never published automatically.</p>
        </CardContent>
      </Card>

      <ImportProgress items={items} setItems={setItems} storageKey={STORAGE_KEY} />
    </div>
  );
}
