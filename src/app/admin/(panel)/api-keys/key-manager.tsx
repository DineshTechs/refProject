"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createKeyAction, deleteKeyAction, setKeyActiveAction, type KeyResult } from "./actions";

export function NewKeyForm() {
  const [name, setName] = useState("");
  const [edit, setEdit] = useState(true);
  const [links, setLinks] = useState(false);
  const [imports, setImports] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(key!);
      toast.success("Key copied.");
    } catch {
      toast.error("Could not copy. Select the key and copy it yourself.");
    }
  };

  return (
    <div className="space-y-4">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await createKeyAction({ name, scopes: [...(edit ? ["edit" as const, ...(links ? ["links" as const] : [])] : []), ...(imports ? ["import" as const] : [])] });
            if (!r.ok) return void toast.error(r.error);
            setKey(r.key!);
            setName("");
            router.refresh();
          });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="key-name">Which website is it for?</Label>
          <Input id="key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="myothersite.com" maxLength={80} required />
        </div>
        <Label className="items-start gap-2 font-normal">
          <Checkbox checked={edit} onCheckedChange={(v) => setEdit(v === true)} />
          <span>Can edit products. Without this it can only read them.</span>
        </Label>
        <Label className="items-start gap-2 font-normal">
          <Checkbox checked={edit && links} disabled={!edit} onCheckedChange={(v) => setLinks(v === true)} />
          <span>Can also change the Amazon, Flipkart and Myntra links. Your earnings depend on these, so turn it on only for a site you control.</span>
        </Label>
        <Label className="items-start gap-2 font-normal">
          <Checkbox checked={imports} onCheckedChange={(v) => setImports(v === true)} />
          <span>Can ask you to import new products: it sends what to search for (for example &quot;dehumidifier for bedroom&quot;) and the best match is imported. Imports follow your Publishing settings, and a key can ask for 20 a day.</span>
        </Label>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          Create key
        </Button>
      </form>
      {key ? (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
          <p className="font-medium">Copy this key now. It is not shown again.</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-1.5">{key}</code>
            <Button type="button" size="sm" variant="outline" onClick={copy}>
              <Copy /> Copy
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function KeyActions({ id, name, isActive }: { id: string; name: string; isActive: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<KeyResult>, done: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error);
      toast.success(done);
      router.refresh();
    });
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setKeyActiveAction(id, !isActive), isActive ? "Key turned off." : "Key turned on.")}>
        {isActive ? "Turn off" : "Turn on"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="text-red-600"
        disabled={pending}
        onClick={() => {
          if (confirm(`Delete the key for ${name}? That site stops working with this API at once.`)) run(() => deleteKeyAction(id), "Key deleted.");
        }}
      >
        Delete
      </Button>
    </div>
  );
}
