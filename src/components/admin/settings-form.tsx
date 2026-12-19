"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/admin/form-fields";
import { saveSettingsAction } from "@/app/admin/(panel)/settings/actions";
import type { SettingGroup } from "@/lib/settings";

/** Optional "Where to get this" link shown under a field. */
type Help = { helpUrl?: string; helpLabel?: string };

export type SettingField = Help &
  (
  | { type: "text" | "url" | "email"; name: string; label: string; hint?: string; placeholder?: string }
  | { type: "textarea"; name: string; label: string; hint?: string; rows?: number }
  | { type: "number"; name: string; label: string; hint?: string; min?: number; max?: number; step?: number }
  | { type: "switch"; name: string; label: string; hint?: string }
  | { type: "select"; name: string; label: string; hint?: string; options: { value: string; label: string }[] }
  | { type: "list"; name: string; label: string; hint?: string }
  | {
      type: "secret";
      name: string;
      label: string;
      hint?: string;
      status: { configured: boolean; source: "database" | "environment" | null; masked: string };
      multiline?: boolean;
    }
  );

function hintOf(f: SettingField, fallback?: string): React.ReactNode {
  const text = f.hint ?? fallback;
  if (!f.helpUrl) return text;
  return (
    <>
      {text ? <>{text} </> : null}
      <a href={f.helpUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
        {f.helpLabel ?? "Where to get this"}
      </a>
    </>
  );
}

function getPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}
function setPath(obj: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const [head, ...rest] = path.split(".");
  if (!rest.length) return { ...obj, [head]: value };
  return { ...obj, [head]: setPath((obj[head] as Record<string, unknown>) ?? {}, rest.join("."), value) };
}

export function SettingsForm({
  group,
  title,
  description,
  fields,
  initial,
}: {
  group: SettingGroup;
  title: string;
  description?: string;
  fields: SettingField[];
  initial: Record<string, unknown>;
}) {
  const [values, setValues] = useState(initial);
  const [secrets, setSecrets] = useState<Record<string, string | undefined>>({});
  const [pending, start] = useTransition();
  const router = useRouter();

  const submit = () =>
    start(async () => {
      const res = await saveSettingsAction(group, values, secrets);
      if (res.ok) {
        toast.success(`${title} saved`);
        setSecrets({});
        router.refresh();
      } else toast.error(res.error);
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          {fields.map((f) => {
            const v = getPath(values, f.name);
            const update = (val: unknown) => setValues((s) => setPath(s, f.name, val));
            const id = `${group}-${f.name}`;
            switch (f.type) {
              case "text":
              case "url":
              case "email":
                return (
                  <Field key={f.name} label={f.label} hint={hintOf(f)} htmlFor={id}>
                    <Input id={id} type={f.type} placeholder={f.placeholder} value={(v as string) ?? ""} onChange={(e) => update(e.target.value)} />
                  </Field>
                );
              case "textarea":
                return (
                  <Field key={f.name} label={f.label} hint={hintOf(f)} htmlFor={id} className="md:col-span-2">
                    <Textarea id={id} rows={f.rows ?? 3} value={(v as string) ?? ""} onChange={(e) => update(e.target.value)} />
                  </Field>
                );
              case "number":
                return (
                  <Field key={f.name} label={f.label} hint={hintOf(f)} htmlFor={id}>
                    <Input
                      id={id}
                      type="number"
                      min={f.min}
                      max={f.max}
                      step={f.step ?? 1}
                      value={v === undefined || v === null ? "" : String(v)}
                      onChange={(e) => update(e.target.value === "" ? undefined : Number(e.target.value))}
                    />
                  </Field>
                );
              case "switch":
                return (
                  <Field key={f.name} label={f.label} hint={hintOf(f)}>
                    <div>
                      <Switch checked={!!v} onCheckedChange={(c) => update(c)} />
                    </div>
                  </Field>
                );
              case "select":
                return (
                  <Field key={f.name} label={f.label} hint={hintOf(f)} htmlFor={id}>
                    <select id={id} className="h-9 w-full rounded-lg border bg-background px-2 text-sm" value={(v as string) ?? ""} onChange={(e) => update(e.target.value)}>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                );
              case "list":
                return (
                  <Field key={f.name} label={f.label} hint={hintOf(f, "One per line.")} htmlFor={id}>
                    <Textarea
                      id={id}
                      rows={3}
                      value={((v as string[]) ?? []).join("\n")}
                      onChange={(e) => update(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))}
                    />
                  </Field>
                );
              case "secret": {
                const s = secrets[f.name];
                return (
                  <Field
                    key={f.name}
                    label={f.label}
                    htmlFor={id}
                    className={f.multiline ? "md:col-span-2" : undefined}
                    hint={
                      <>
                        {f.status.configured ? (
                          <Badge variant="secondary" className="mr-2">
                            Set {f.status.source === "environment" ? "via environment" : ""} {f.status.masked}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="mr-2">
                            Not set
                          </Badge>
                        )}
                        {f.hint ?? "Stored encrypted on the server and never shown again. Leave blank to keep the current value."}
                        {f.status.source === "database" ? (
                          <button type="button" className="ml-2 underline" onClick={() => setSecrets((x) => ({ ...x, [f.name]: "" }))}>
                            {s === "" ? "will be removed on save" : "remove"}
                          </button>
                        ) : null}
                      </>
                    }
                  >
                    {f.multiline ? (
                      <Textarea id={id} rows={4} autoComplete="off" value={s ?? ""} onChange={(e) => setSecrets((x) => ({ ...x, [f.name]: e.target.value || undefined }))} />
                    ) : (
                      <Input
                        id={id}
                        type="password"
                        autoComplete="new-password"
                        value={s ?? ""}
                        placeholder={f.status.configured ? "••••••••  (unchanged)" : ""}
                        onChange={(e) => setSecrets((x) => ({ ...x, [f.name]: e.target.value || undefined }))}
                      />
                    )}
                  </Field>
                );
              }
            }
          })}
        </div>
        <Button onClick={submit} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
      </CardContent>
    </Card>
  );
}
