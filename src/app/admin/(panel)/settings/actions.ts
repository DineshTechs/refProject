"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { z } from "zod";
import {
  aiProviderSchema,
  getSettings,
  providerChain,
  setProviderKey,
  saveSettings,
  secretFields,
  setSecret,
  settingSchemas,
  type SettingGroup,
} from "@/lib/settings";

export type SettingsResult = { ok: true } | { ok: false; error: string };

/**
 * Saves a settings group. `secrets` holds new secret values: undefined keeps
 * the stored value, "" clears it. Secrets are never echoed back.
 */
export async function saveSettingsAction(
  group: SettingGroup,
  values: Record<string, unknown>,
  secrets: Record<string, string | undefined> = {},
): Promise<SettingsResult> {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  if (!(group in settingSchemas)) return { ok: false, error: "Unknown settings group." };
  const current = await getSettings(group);
  const parsed = settingSchemas[group].safeParse({ ...current, ...values });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: `${i.path.join(".")}: ${i.message}` };
  }
  await saveSettings(group, parsed.data as never);

  const allowed = (secretFields as Record<string, Record<string, string>>)[group] ?? {};
  for (const [name, value] of Object.entries(secrets)) {
    if (value === undefined || !(name in allowed)) continue;
    if (value.length > 20000) return { ok: false, error: `${name} is too long.` };
    await setSecret(group as never, name as never, value.trim());
  }

  await audit({
    adminId: admin.id,
    action: "settings.update",
    entityType: "Settings",
    entityId: group,
    details: { fields: Object.keys(values), secretsChanged: Object.keys(secrets).filter((k) => secrets[k] !== undefined) },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Saves the AI provider chain (priority = array order). `keys` holds new API
 * keys by provider id: undefined keeps the stored key, "" clears it. Keys of
 * removed providers are deleted.
 */
export async function saveAIProvidersAction(
  providers: unknown,
  keys: Record<string, string | undefined> = {},
): Promise<SettingsResult> {
  const admin = await requireAdmin(["OWNER", "ADMIN"]);
  const parsed = z.array(aiProviderSchema).max(6).safeParse(providers);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: `Provider ${Number(i.path[0]) + 1}: ${i.path.slice(1).join(".")} ${i.message}` };
  }
  const list = parsed.data;
  if (new Set(list.map((p) => p.id)).size !== list.length) return { ok: false, error: "Duplicate provider id." };
  const bad = list.find((p) => p.type === "openai-compatible" && !p.baseUrl);
  if (bad) return { ok: false, error: "An OpenAI-compatible provider needs a base URL." };

  const current = await getSettings("ai");
  const previous = providerChain(current);
  await saveSettings("ai", { ...current, providers: list });
  for (const [id, value] of Object.entries(keys)) {
    if (value === undefined || !list.some((p) => p.id === id)) continue;
    if (value.length > 2000) return { ok: false, error: "API key is too long." };
    await setProviderKey(id, value.trim());
  }
  for (const old of previous) {
    if (!list.some((p) => p.id === old.id)) await setProviderKey(old.id, "");
  }
  await audit({
    adminId: admin.id,
    action: "settings.ai_providers",
    entityType: "Settings",
    entityId: "ai",
    details: { order: list.map((p) => `${p.type}:${p.model}${p.enabled ? "" : " (off)"}`), keysChanged: Object.keys(keys).filter((k) => keys[k] !== undefined) },
  });
  revalidatePath("/admin/settings/ai");
  return { ok: true };
}
