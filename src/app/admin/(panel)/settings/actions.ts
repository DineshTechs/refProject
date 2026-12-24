"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { OTHER_STORES } from "@/lib/affiliate/marketplace";
import { checkAffiliateLinks } from "@/lib/amazon/link-check";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { z } from "zod";
import { rateLimit } from "@/lib/rate-limit";
import { listProviderModels, type ModelOption } from "@/lib/ai/models";
import {
  AI_PROVIDER_TYPES,
  type AIProviderType,
  aiProviderSchema,
  getProviderKey,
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
  const admin = await requirePermission("settings");
  // Whoever sets the bot token can sign in as any linked admin, so that stays with the owner (see settings/telegram).
  if (!(group in settingSchemas) || group === "telegram") return { ok: false, error: "Unknown settings group." };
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

  // These settings decide whether Flipkart and Myntra links earn, so their status is checked again.
  if (["cuelinks", "flipkart", "myntra"].includes(group)) after(() => checkAffiliateLinks({ marketplaces: OTHER_STORES, limit: 5000 }).catch((e) => console.error("link check failed", e)));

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
  const admin = await requirePermission("settings");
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

/**
 * Lists a provider's models. Uses the key typed in the form when given (it is
 * not stored), otherwise the saved key for that provider id.
 */
export async function listModelsAction(input: {
  id: string;
  type: AIProviderType;
  baseUrl?: string;
  apiKey?: string;
}): Promise<{ ok: true; models: ModelOption[] } | { ok: false; error: string }> {
  const admin = await requirePermission("settings");
  const limit = await rateLimit(`models:${admin.id}`, 30, 300);
  if (!limit.ok) return { ok: false, error: "Too many requests. Try again in a few minutes." };
  if (!AI_PROVIDER_TYPES.includes(input.type)) return { ok: false, error: "Unknown provider." };
  if (input.type === "openai-compatible" && !/^https:\/\//.test(input.baseUrl ?? "")) return { ok: false, error: "Enter the https:// base URL first." };
  const apiKey = input.apiKey?.trim() || (/^[a-z0-9-]{1,40}$/.test(input.id) ? await getProviderKey({ id: input.id, type: input.type }) : "");
  if (!apiKey) return { ok: false, error: "Enter the API key first." };
  try {
    const models = await listProviderModels({ type: input.type, baseUrl: input.baseUrl, apiKey });
    if (!models.length) return { ok: false, error: "The provider returned no chat models for this key." };
    return { ok: true, models };
  } catch (e) {
    const status = (e as { status?: number }).status;
    return { ok: false, error: status === 401 || status === 403 ? "The API key was rejected." : `Could not load models: ${(e as Error).message}` };
  }
}
