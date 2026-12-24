"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { quickAdd } from "@/lib/import/quick-add";
import type { ImportItem } from "@/lib/import/types";
import { drainQueue } from "@/lib/jobs/queue";
import { rateLimit } from "@/lib/rate-limit";
import { describeFix, fixProductSeoNow } from "@/lib/seo/fix-now";

/** Adds the products linked in the text, with details, content and SEO done by the import. */
export async function quickAddAction(text: string, mode: "DRAFT" | "PUBLISH"): Promise<{ items: ImportItem[]; error?: string }> {
  const admin = await requirePermission("products");
  if (!(await rateLimit(`import:${admin.id}`, 60, 60)).ok) return { items: [], error: "Too many imports. Wait a minute and try again." };
  const items = await quickAdd(String(text ?? "").slice(0, 20_000), { mode: mode === "PUBLISH" ? "PUBLISH" : "DRAFT", adminId: admin.id });
  if (!items.length) return { items, error: "No Amazon India, Flipkart or Myntra product link found in that." };
  // The background worker does the rest; this just starts the first ones sooner.
  if (items.some((i) => i.jobId)) after(() => drainQueue(2).catch(() => undefined));
  return { items };
}

/** Fixes one product's SEO: missing details, safe fixes, then AI writing for thin texts. */
export async function fixProductSeoAction(id: string): Promise<{ message: string; ok: boolean }> {
  const admin = await requirePermission("products");
  if (!(await rateLimit(`ai:${admin.id}`, 30, 300)).ok) return { ok: false, message: "Too many fixes at once. Wait a few minutes and try again." };
  const r = await fixProductSeoNow(String(id));
  await audit({ adminId: admin.id, action: "seo.autofix", entityType: "Product", entityId: id, details: { fixes: r.fixed.length, before: r.before, after: r.after } });
  revalidatePath("/admin/quick");
  return { ok: !r.problem && !r.open.length, message: describeFix(r) };
}
