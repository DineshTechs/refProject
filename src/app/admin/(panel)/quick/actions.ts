"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { quickAdd } from "@/lib/import/quick-add";
import type { ImportItem } from "@/lib/import/types";
import { drainQueue } from "@/lib/jobs/queue";
import { revalidatePublic } from "@/lib/products/service";
import { rateLimit } from "@/lib/rate-limit";
import { applySeoFixes } from "@/lib/seo/apply-autofix";

/** Adds the products linked in the text, with details, content and SEO done by the import. */
export async function quickAddAction(text: string, mode: "DRAFT" | "PUBLISH"): Promise<{ items: ImportItem[]; error?: string }> {
  const admin = await requirePermission("products");
  if (!(await rateLimit(`import:${admin.id}`, 60, 60)).ok) return { items: [], error: "Too many imports. Wait a minute and try again." };
  const items = await quickAdd(String(text ?? "").slice(0, 20_000), { mode: mode === "PUBLISH" ? "PUBLISH" : "DRAFT", adminId: admin.id });
  if (!items.length) return { items, error: "No Amazon India or Flipkart product link found in that." };
  // The background worker does the rest; this just starts the first ones sooner.
  if (items.some((i) => i.jobId)) after(() => drainQueue(2).catch(() => undefined));
  return { items };
}

/** The safe automatic SEO fixes for one product. */
export async function fixProductSeoAction(id: string): Promise<{ message: string }> {
  const admin = await requirePermission("products");
  const { changes, published, slug } = await applySeoFixes(String(id));
  if (published && changes.length) revalidatePublic(slug);
  await audit({ adminId: admin.id, action: "seo.autofix", entityType: "Product", entityId: id, details: { fixes: changes.length } });
  revalidatePath("/admin/quick");
  return { message: changes.length ? `Fixed: ${changes.join("; ")}` : "Nothing left to fix automatically." };
}
