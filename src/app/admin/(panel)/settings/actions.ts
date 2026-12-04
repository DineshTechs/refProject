"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import {
  getSettings,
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
