"use server";

import { revalidatePath } from "next/cache";
import { modelKey } from "@/lib/ai/pricing";
import { accountOf } from "@/lib/ai/usage-report";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { getSettings, providerChain, saveSettings, settingSchemas, type Settings } from "@/lib/settings";

type Result = { ok: true } | { ok: false; error: string };

async function save(adminId: string, next: Settings<"aiUsage">, field: string): Promise<Result> {
  const parsed = settingSchemas.aiUsage.safeParse(next);
  if (!parsed.success) return { ok: false, error: "Enter a number that is zero or more." };
  await saveSettings("aiUsage", parsed.data);
  await audit({ adminId, action: "settings.update", entityType: "Settings", entityId: "aiUsage", details: { fields: [field] } });
  revalidatePath("/admin/ai-usage");
  return { ok: true };
}

/** Sets what is left on an AI account from now on, or a monthly limit. A null amount removes it. */
export async function saveBudgetAction(account: string, mode: "credit" | "monthly", amount: number | null): Promise<Result> {
  const admin = await requirePermission("settings");
  const accounts = providerChain(await getSettings("ai")).map((p) => accountOf({ provider: p.type, providerId: p.id }));
  const settings = await getSettings("aiUsage");
  if (!accounts.includes(account) && !Object.hasOwn(settings.budgets, account)) return { ok: false, error: "This AI provider is no longer set up." };
  const budgets = { ...settings.budgets };
  if (amount === null) delete budgets[account];
  else budgets[account] = { mode, amount, since: new Date().toISOString() };
  return save(admin.id, { ...settings, budgets }, `budgets.${account}`);
}

/** Sets the price of a model in dollars per million tokens. A null price goes back to the list price. */
export async function savePriceAction(model: string, price: { input: number; output: number } | null): Promise<Result> {
  const admin = await requirePermission("settings");
  const name = String(model).trim();
  if (!name) return { ok: false, error: "Enter a model name." };
  const settings = await getSettings("aiUsage");
  const prices = settings.prices.filter((p) => modelKey(p.model) !== modelKey(name));
  if (price) prices.push({ model: name, input: price.input, output: price.output });
  if (prices.length > 50) return { ok: false, error: "At most 50 prices." };
  return save(admin.id, { ...settings, prices }, `prices.${name}`);
}
