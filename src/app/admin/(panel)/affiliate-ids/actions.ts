"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { ID_STORES, normalizeAffiliateId, STORE_LABEL, type Store } from "@/lib/affiliate/ids";
import { addAffiliateId, findAffiliateId, makeDefaultId, moveLinks, removeAffiliateId } from "@/lib/affiliate/registry";
import { db } from "@/lib/db";

export type IdResult = { ok: true; message: string } | { ok: false; error: string };

const storeSchema = z.enum(ID_STORES);

function done(message: string): IdResult {
  revalidatePath("/admin/affiliate-ids");
  revalidatePath("/admin/products");
  revalidatePath("/admin/team");
  return { ok: true, message };
}

const fail = (error: string): IdResult => ({ ok: false, error });

const idHint = (store: Store) => (store === "AMAZON" ? "an Amazon tracking ID like yourname-21" : "a Flipkart affiliate ID (letters, numbers, dot, dash, underscore)");

/** Adds an ID for the site or for a team member. Only the owner assigns IDs to team members. */
export async function addIdAction(input: { store: string; id: string; ownerId: string }): Promise<IdResult> {
  const admin = await requirePermission("affiliateIds");
  const store = storeSchema.safeParse(input.store);
  if (!store.success) return fail("Choose a store.");
  const id = normalizeAffiliateId(store.data, input.id ?? "");
  if (!id) return fail(`Enter ${idHint(store.data)}.`);
  const ownerId = input.ownerId && input.ownerId !== "site" ? input.ownerId : null;
  if (ownerId && admin.role !== "OWNER") return fail("Only the owner can give IDs to team members.");
  const existing = await findAffiliateId(store.data, id);
  if (existing) return fail(`${id} is already listed (${existing.owner}).`);
  try {
    await addAffiliateId(store.data, id, ownerId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not add the ID.");
  }
  const owner = ownerId ? ((await db.admin.findUnique({ where: { id: ownerId }, select: { name: true } }))?.name ?? "team member") : "the site";
  await audit({ adminId: admin.id, action: "affiliateId.add", details: { store: store.data, id, ownerId } });
  return done(`${STORE_LABEL[store.data]} ID ${id} added for ${owner}.`);
}

export async function removeIdAction(input: { store: string; id: string }): Promise<IdResult> {
  const admin = await requirePermission("affiliateIds");
  const store = storeSchema.safeParse(input.store);
  if (!store.success) return fail("Unknown store.");
  const e = await findAffiliateId(store.data, input.id ?? "");
  if (!e) return fail("That ID is not listed any more.");
  if (e.kind === "member" && admin.role !== "OWNER") return fail("Only the owner can change team members' IDs.");
  await removeAffiliateId(e);
  await audit({ adminId: admin.id, action: "affiliateId.remove", details: { store: e.store, id: e.id, kind: e.kind, owner: e.owner } });
  const note = e.kind === "default" ? " New imports get no ID until you make another one the default." : "";
  return done(`${e.id} removed from the list. Links that carry it keep it until you switch them.${note}`);
}

export async function makeDefaultAction(input: { store: string; id: string }): Promise<IdResult> {
  const admin = await requirePermission("affiliateIds");
  const store = storeSchema.safeParse(input.store);
  if (!store.success) return fail("Unknown store.");
  const e = await findAffiliateId(store.data, input.id ?? "");
  if (!e) return fail("That ID is not listed any more.");
  if (e.kind === "member") return fail("A team member's ID can't be the site default. Add it as a site ID first.");
  await makeDefaultId(e);
  await audit({ adminId: admin.id, action: "affiliateId.default", details: { store: e.store, id: e.id } });
  return done(`${e.id} is now the default ${STORE_LABEL[e.store]} ID for new products.`);
}

/** Switches every link of a store from one ID (or from no ID) to another. */
export async function switchLinksAction(input: { store: string; from: string; to: string }): Promise<IdResult> {
  const admin = await requirePermission("affiliateIds");
  const store = storeSchema.safeParse(input.store);
  if (!store.success) return fail("Choose a store.");
  const to = normalizeAffiliateId(store.data, input.to ?? "");
  if (!to) return fail(`Enter ${idHint(store.data)} to switch to.`);
  const from = input.from === "__none__" ? null : (input.from ?? "").trim();
  if (from !== null && !from) return fail("Choose the ID to switch from.");
  if (from && from.toLowerCase() === to.toLowerCase()) return fail("Choose two different IDs.");
  if (!(await findAffiliateId(store.data, to))) return fail(`Add ${to} to the list first, so its clicks are tracked under an owner.`);
  const r = await moveLinks(store.data, from, to);
  await audit({ adminId: admin.id, action: "affiliateId.switch", details: { store: store.data, from, to, ...r } });
  if (!r.matched) return fail(`No ${STORE_LABEL[store.data]} links carry ${from ?? "no ID"}.`);
  const skipped = r.skipped ? ` ${r.skipped} short link(s) were left as they are: open those products and paste a full Flipkart link.` : "";
  return done(`${r.moved} of ${r.matched} ${STORE_LABEL[store.data]} link(s) now use ${to}.${skipped}`);
}
