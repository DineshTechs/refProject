"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { API_SCOPES, createApiKey } from "@/lib/public-api/keys";

export type KeyResult = { ok: true; key?: string } | { ok: false; error: string };

const input = z.object({
  name: z.string().trim().min(1, "Enter the website's name.").max(80),
  scopes: z.array(z.enum(API_SCOPES)).max(API_SCOPES.length),
});

/** Only the owner manages keys: one can hand out edit access to every product. */
export async function createKeyAction(raw: { name: string; scopes: string[] }): Promise<KeyResult> {
  const owner = await requireAdmin(["OWNER"]);
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const scopes = parsed.data.scopes.includes("edit") ? [...new Set(parsed.data.scopes)] : [];
  const { key, id } = await createApiKey(parsed.data.name, scopes);
  await audit({ adminId: owner.id, action: "apiKey.create", entityType: "ApiKey", entityId: id, details: { name: parsed.data.name, scopes } });
  revalidatePath("/admin/api-keys");
  return { ok: true, key };
}

export async function setKeyActiveAction(id: string, isActive: boolean): Promise<KeyResult> {
  const owner = await requireAdmin(["OWNER"]);
  const { count } = await db.apiKey.updateMany({ where: { id: String(id) }, data: { isActive: !!isActive } });
  if (!count) return { ok: false, error: "That key no longer exists." };
  await audit({ adminId: owner.id, action: isActive ? "apiKey.on" : "apiKey.off", entityType: "ApiKey", entityId: id });
  revalidatePath("/admin/api-keys");
  return { ok: true };
}

export async function deleteKeyAction(id: string): Promise<KeyResult> {
  const owner = await requireAdmin(["OWNER"]);
  const { count } = await db.apiKey.deleteMany({ where: { id: String(id) } });
  if (!count) return { ok: false, error: "That key no longer exists." };
  await audit({ adminId: owner.id, action: "apiKey.delete", entityType: "ApiKey", entityId: id });
  revalidatePath("/admin/api-keys");
  return { ok: true };
}
