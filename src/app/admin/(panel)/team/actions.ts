"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { hashPassword, passwordPolicyError } from "@/lib/auth/password";
import { PARTNER_TAG_RE } from "@/lib/amazon/url";

/** Only the owner manages the team. */
const requireOwner = () => requireAdmin(["OWNER"]);

const memberSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200),
  role: z.enum(["EDITOR", "ADMIN"]),
  password: z.string().max(200),
});

export type TeamFormState = { ok?: boolean; error?: string };
export type TeamResult = { ok: true } | { ok: false; error: string };

export async function addMember(_prev: TeamFormState, fd: FormData): Promise<TeamFormState> {
  const owner = await requireOwner();
  const parsed = memberSchema.safeParse({ name: fd.get("name"), email: fd.get("email"), role: fd.get("role"), password: fd.get("password") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const policy = passwordPolicyError(d.password);
  if (policy) return { error: policy };
  if (await db.admin.findUnique({ where: { email: d.email } })) return { error: "Someone with this email already has an account." };
  const created = await db.admin.create({
    data: { name: d.name, email: d.email, role: d.role, passwordHash: await hashPassword(d.password) },
  });
  await audit({ adminId: owner.id, action: "team.add", entityType: "Admin", entityId: created.id, details: { email: d.email, role: d.role } });
  revalidatePath("/admin/team");
  return { ok: true };
}

/** Loads a team member the owner may change: never the owner accounts. */
async function editable(id: string) {
  const member = await db.admin.findUnique({ where: { id } });
  if (!member || member.role === "OWNER") return null;
  return member;
}

export async function setMemberRole(id: string, role: "EDITOR" | "ADMIN"): Promise<TeamResult> {
  const owner = await requireOwner();
  if (!["EDITOR", "ADMIN"].includes(role)) return { ok: false, error: "Unknown role." };
  if (!(await editable(id))) return { ok: false, error: "This account cannot be changed here." };
  await db.admin.update({ where: { id }, data: { role } });
  await audit({ adminId: owner.id, action: "team.role", entityType: "Admin", entityId: id, details: { role } });
  revalidatePath("/admin/team");
  return { ok: true };
}

export async function setMemberActive(id: string, isActive: boolean): Promise<TeamResult> {
  const owner = await requireOwner();
  if (!(await editable(id))) return { ok: false, error: "This account cannot be changed here." };
  await db.admin.update({ where: { id }, data: { isActive } });
  // Signing out a deactivated member takes effect at once.
  if (!isActive) await db.session.deleteMany({ where: { adminId: id } });
  await audit({ adminId: owner.id, action: isActive ? "team.activate" : "team.deactivate", entityType: "Admin", entityId: id });
  revalidatePath("/admin/team");
  return { ok: true };
}

export async function resetMemberPassword(id: string, password: string): Promise<TeamResult> {
  const owner = await requireOwner();
  const member = await editable(id);
  if (!member) return { ok: false, error: "This account cannot be changed here." };
  const policy = passwordPolicyError(password);
  if (policy) return { ok: false, error: policy };
  await db.admin.update({ where: { id }, data: { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null } });
  await db.session.deleteMany({ where: { adminId: id } });
  await db.rateLimitBucket.deleteMany({ where: { key: `login:email:${member.email}` } });
  await audit({ adminId: owner.id, action: "team.password", entityType: "Admin", entityId: id });
  return { ok: true };
}

/** Sets the Amazon tracking IDs that belong to a person (any account, including the owner's). */
export async function setMemberTags(id: string, raw: string): Promise<TeamResult> {
  const owner = await requireOwner();
  const tags = [...new Set(raw.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean))];
  if (tags.length > 10) return { ok: false, error: "At most 10 tracking IDs per person." };
  const bad = tags.find((t) => !PARTNER_TAG_RE.test(t));
  if (bad) return { ok: false, error: `"${bad}" is not a valid tracking ID (letters, numbers and dashes, e.g. name-21).` };
  const others = await db.admin.findMany({ where: { id: { not: id }, affiliateTags: { hasSome: tags } }, select: { name: true, affiliateTags: true } });
  const clash = others.find((o) => o.affiliateTags.some((t) => tags.includes(t)));
  if (clash) return { ok: false, error: `One of these tracking IDs is already assigned to ${clash.name}.` };
  const member = await db.admin.update({ where: { id }, data: { affiliateTags: tags } }).catch(() => null);
  if (!member) return { ok: false, error: "Account not found." };
  await audit({ adminId: owner.id, action: "team.tags", entityType: "Admin", entityId: id, details: { tags } });
  revalidatePath("/admin/team");
  return { ok: true };
}
