"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, List, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/admin/form-fields";
import { listModelsAction, saveAIProvidersAction } from "../actions";
import type { AIProvider, AIProviderType } from "@/lib/settings";

type KeyStatus = { configured: boolean; source: "database" | "environment" | null; masked: string };
type Row = AIProvider & { keyStatus: KeyStatus };

const TYPES: { value: AIProviderType; label: string; model: string; hint: string }[] = [
  { value: "openai", label: "OpenAI", model: "gpt-5-mini", hint: "Key from platform.openai.com. Env fallback: OPENAI_API_KEY." },
  { value: "anthropic", label: "Anthropic Claude", model: "claude-opus-5-5", hint: "Key from console.anthropic.com. Env fallback: ANTHROPIC_API_KEY." },
  { value: "gemini", label: "Google Gemini", model: "", hint: "Key from aistudio.google.com. Use a model name listed there, e.g. a current Flash model. Env fallback: GEMINI_API_KEY." },
  {
    value: "openai-compatible",
    label: "OpenAI-compatible (Groq, OpenRouter, DeepSeek, Mistral…)",
    model: "",
    hint: "Any service with an OpenAI-style /chat/completions API. Enter its base URL and model name.",
  },
];

const newId = () => `p-${Math.random().toString(36).slice(2, 10)}`;

export function ProvidersEditor({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initial);
  const [keys, setKeys] = useState<Record<string, string | undefined>>({});
  const [pending, start] = useTransition();
  const [models, setModels] = useState<Record<string, { id: string; label?: string }[]>>({});
  const [loadingModels, setLoadingModels] = useState<string | null>(null);
  const router = useRouter();

  const loadModels = async (r: Row) => {
    setLoadingModels(r.id);
    try {
      const res = await listModelsAction({ id: r.id, type: r.type, baseUrl: r.baseUrl, apiKey: keys[r.id] });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setModels((m) => ({ ...m, [r.id]: res.models }));
      toast.success(`${res.models.length} models found. Pick one from the Model field.`);
    } finally {
      setLoadingModels(null);
    }
  };

  const update = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const n = [...r];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const add = () =>
    setRows((r) => [
      ...r,
      { id: newId(), type: "anthropic", label: "", model: "claude-opus-5-5", baseUrl: "", enabled: true, keyStatus: { configured: false, source: null, masked: "" } },
    ]);

  const save = () =>
    start(async () => {
      const providers = rows.map((r) => ({ id: r.id, type: r.type, label: r.label, model: r.model, baseUrl: r.baseUrl, enabled: r.enabled }));
      const res = await saveAIProvidersAction(providers, keys);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("AI providers saved");
      setKeys({});
      router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">AI providers (in priority order)</CardTitle>
        <CardDescription>
          The first working provider is used. If it fails (wrong key, rate limit, outage or invalid output), the next one is tried
          automatically, and a failing provider is skipped for a few minutes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">No providers yet. Add one to use AI content generation.</p> : null}
        {rows.map((r, i) => {
          const type = TYPES.find((t) => t.value === r.type)!;
          const keyValue = keys[r.id];
          return (
            <div key={r.id} className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={i === 0 ? "default" : "secondary"}>{i === 0 ? "1st choice" : `Fallback ${i}`}</Badge>
                <span className="text-sm font-medium">{r.label || type.label.split(" (")[0]}</span>
                <div className="ml-auto flex items-center gap-1">
                  <label className="mr-2 flex items-center gap-2 text-sm">
                    <Switch checked={r.enabled} onCheckedChange={(v) => update(i, { enabled: v })} /> Enabled
                  </label>
                  <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove provider"
                    onClick={() => {
                      if (confirm("Remove this provider? Its saved API key is deleted when you save.")) setRows((x) => x.filter((_, j) => j !== i));
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Provider" hint={type.hint}>
                  <select
                    className="h-9 w-full rounded-lg border bg-background px-2 text-sm"
                    value={r.type}
                    onChange={(e) => {
                      const t = TYPES.find((x) => x.value === e.target.value)!;
                      update(i, { type: t.value, model: t.model || r.model });
                      setModels((m) => ({ ...m, [r.id]: [] }));
                    }}
                  >
                    {TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Model"
                  hint={
                    models[r.id]?.length
                      ? `${models[r.id].length} models available for your key. Pick one from the list.`
                      : "Type a model name, or load the list your API key can use."
                  }
                >
                  <div className="flex gap-2">
                    {models[r.id]?.length ? (
                      <select className="h-9 w-full rounded-lg border bg-background px-2 text-sm" value={r.model} onChange={(e) => update(i, { model: e.target.value })}>
                        {models[r.id].some((m) => m.id === r.model) ? null : <option value={r.model}>{r.model || "Choose a model"}</option>}
                        {models[r.id].map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input value={r.model} onChange={(e) => update(i, { model: e.target.value })} placeholder="Model name" />
                    )}
                    <Button type="button" variant="outline" disabled={loadingModels === r.id} onClick={() => void loadModels(r)}>
                      {loadingModels === r.id ? <Loader2 className="animate-spin" /> : <List />} Load models
                    </Button>
                  </div>
                </Field>
                {r.type === "openai-compatible" ? (
                  <Field label="Base URL">
                    <Input value={r.baseUrl} onChange={(e) => update(i, { baseUrl: e.target.value })} placeholder="https://api.groq.com/openai/v1" />
                  </Field>
                ) : null}
                <Field label="Name (optional)">
                  <Input value={r.label} onChange={(e) => update(i, { label: e.target.value })} placeholder={type.label.split(" (")[0]} />
                </Field>
                <Field
                  label="API key"
                  hint={
                    keyValue !== undefined
                      ? keyValue === ""
                        ? "Will be removed when you save."
                        : "New key will be saved encrypted."
                      : r.keyStatus.configured
                        ? `Saved (${r.keyStatus.masked}${r.keyStatus.source === "environment" ? ", from .env" : ""}). Leave empty to keep it.`
                        : "Not set."
                  }
                >
                  <div className="flex gap-2">
                    <Input
                      type="password"
                      autoComplete="off"
                      value={keyValue ?? ""}
                      onChange={(e) => setKeys((k) => ({ ...k, [r.id]: e.target.value || undefined }))}
                      placeholder={r.keyStatus.configured ? "••••••••" : "Paste API key"}
                    />
                    {r.keyStatus.source === "database" ? (
                      <Button variant="outline" onClick={() => setKeys((k) => ({ ...k, [r.id]: "" }))}>
                        Clear
                      </Button>
                    ) : null}
                  </div>
                </Field>
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={add} disabled={rows.length >= 6}>
            <Plus /> Add provider
          </Button>
          <Button onClick={save} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Save providers
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
