"use server";

import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { db } from "@/lib/db";
import { requireAdmin, requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { AIError } from "@/lib/ai/client";
import { generateComparisonContent, generateGuideContent } from "@/lib/ai/guide-content";
import { fillEmptyGuide } from "@/lib/content/guide-generation";
import {
  EditorialError,
  saveComparison,
  saveGuide,
  setComparisonStatus,
  setGuideStatus,
} from "@/lib/content/editorial";

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof ZodError) {
    const i = e.issues[0];
    return { ok: false, error: `${i.path.join(".") || "input"}: ${i.message}` };
  }
  if (e instanceof EditorialError || e instanceof AIError) return { ok: false, error: e.message };
  console.error(e);
  return { ok: false, error: "Something went wrong. Check the server log." };
}

export type PickerProduct = { id: string; title: string; asin: string; status: string; image: string | null };

/** Product search for pickers in the admin (guides, comparisons, homepage). */
export async function searchProductsForPicker(q: string): Promise<PickerProduct[]> {
  await requireAdmin();
  const term = q.trim().slice(0, 100);
  const rows = await db.product.findMany({
    where: term
      ? { OR: [{ title: { contains: term, mode: "insensitive" } }, { asin: { equals: term.toUpperCase() } }, { brand: { contains: term, mode: "insensitive" } }] }
      : {},
    select: { id: true, title: true, asin: true, status: true, images: { where: { isPrimary: true }, select: { url: true }, take: 1 } },
    orderBy: { updatedAt: "desc" },
    take: 15,
  });
  return rows.map((r) => ({ id: r.id, title: r.title, asin: r.asin, status: r.status, image: r.images[0]?.url ?? null }));
}

// ---------------------------------------------------------------- guides

export async function saveGuideAction(id: string | null, input: unknown, publish?: "PUBLISHED" | "DRAFT"): Promise<Result<{ id: string }>> {
  const admin = await requirePermission("guides");
  let guideId: string;
  try {
    const g = await saveGuide(id, input);
    guideId = g.id;
    if (publish) await setGuideStatus(g.id, publish);
    await audit({ adminId: admin.id, action: id ? "guide.update" : "guide.create", entityType: "BuyingGuide", entityId: g.id, details: publish ? { status: publish } : undefined });
  } catch (e) {
    return fail(e);
  }
  if (!id) redirect(`/admin/guides/${guideId}`);
  return { ok: true, data: { id: guideId } };
}

/** Saves a new guide as a draft without leaving the editor, so AI text written for it has a place to go. */
export async function createGuideDraftAction(input: unknown): Promise<Result<{ id: string; slug: string }>> {
  const admin = await requirePermission("guides");
  try {
    const g = await saveGuide(null, input);
    await audit({ adminId: admin.id, action: "guide.create", entityType: "BuyingGuide", entityId: g.id });
    return { ok: true, data: { id: g.id, slug: g.slug } };
  } catch (e) {
    return fail(e);
  }
}

export async function setGuideStatusAction(id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED"): Promise<Result> {
  const admin = await requirePermission("guides");
  try {
    await setGuideStatus(id, status);
    await audit({ adminId: admin.id, action: "guide.status", entityType: "BuyingGuide", entityId: id, details: { status } });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteGuideAction(id: string) {
  const admin = await requirePermission("guides");
  const g = await db.buyingGuide.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "guide.delete", entityType: "BuyingGuide", entityId: id, details: { title: g.title } });
  redirect("/admin/guides");
}

export async function generateGuideAction(input: {
  guideId: string | null;
  title: string;
  productIds: string[];
  categoryId: string | null;
  focus?: string;
  language?: string;
  kind?: "BUYING" | "GIFT";
  giftType?: "RECIPIENT" | "OCCASION" | "INTEREST" | null;
}): Promise<Result<Awaited<ReturnType<typeof generateGuideContent>>["values"] & { warnings: string[] }>> {
  const admin = await requirePermission("guides");
  const limit = await rateLimit(`ai:${admin.id}`, 30, 300);
  if (!limit.ok) return { ok: false, error: "AI generation limit reached. Try again in a few minutes." };
  if (input.title.trim().length < 5) return { ok: false, error: "Enter a title first." };
  const ai = await getSettings("ai");
  const job = await db.aIContentJob.create({
    data: { kind: "guide_full", status: "RUNNING", guideId: input.guideId, provider: ai.provider, model: ai.model, language: input.language ?? ai.language },
  });
  try {
    const gen = await generateGuideContent({ ...input, productIds: input.productIds.slice(0, 12) });
    await db.aIContentJob.update({
      where: { id: job.id },
      data: {
        status: "COMPLETED",
        model: gen.model,
        promptTokens: gen.usage.prompt,
        completionTokens: gen.usage.completion,
        output: gen.values as object,
        validation: { warnings: gen.warnings },
        finishedAt: new Date(),
      },
    });
    // The editor may be closed by now. If this fails, the text is still offered when the guide is opened.
    if (input.guideId) await fillEmptyGuide(input.guideId, gen.values).catch((e) => console.error("[guides] could not save AI text", e));
    return { ok: true, data: { ...gen.values, warnings: gen.warnings } };
  } catch (e) {
    await db.aIContentJob.update({ where: { id: job.id }, data: { status: "FAILED", error: (e as Error).message, finishedAt: new Date() } });
    return fail(e);
  }
}

// ---------------------------------------------------------------- comparisons

export async function saveComparisonAction(id: string | null, input: unknown, publish?: "PUBLISHED" | "DRAFT"): Promise<Result<{ id: string }>> {
  const admin = await requirePermission("comparisons");
  let cid: string;
  try {
    const c = await saveComparison(id, input, { isAuto: false });
    cid = c.id;
    if (publish) await setComparisonStatus(c.id, publish);
    await audit({ adminId: admin.id, action: id ? "comparison.update" : "comparison.create", entityType: "Comparison", entityId: c.id });
  } catch (e) {
    return fail(e);
  }
  if (!id) redirect(`/admin/comparisons/${cid}`);
  return { ok: true, data: { id: cid } };
}

export async function setComparisonStatusAction(id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED"): Promise<Result> {
  const admin = await requirePermission("comparisons");
  try {
    await setComparisonStatus(id, status);
    await audit({ adminId: admin.id, action: "comparison.status", entityType: "Comparison", entityId: id, details: { status } });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteComparisonAction(id: string) {
  const admin = await requirePermission("comparisons");
  const c = await db.comparison.delete({ where: { id } });
  await audit({ adminId: admin.id, action: "comparison.delete", entityType: "Comparison", entityId: id, details: { title: c.title } });
  redirect("/admin/comparisons");
}

export async function generateComparisonAction(productIds: string[]): Promise<Result<Awaited<ReturnType<typeof generateComparisonContent>>["values"] & { warnings: string[] }>> {
  const admin = await requirePermission("comparisons");
  const limit = await rateLimit(`ai:${admin.id}`, 30, 300);
  if (!limit.ok) return { ok: false, error: "AI generation limit reached. Try again in a few minutes." };
  const ai = await getSettings("ai");
  const job = await db.aIContentJob.create({ data: { kind: "comparison", status: "RUNNING", provider: ai.provider, model: ai.model, language: ai.language } });
  try {
    const gen = await generateComparisonContent(productIds.slice(0, 4));
    await db.aIContentJob.update({
      where: { id: job.id },
      data: { status: "COMPLETED", model: gen.model, promptTokens: gen.usage.prompt, completionTokens: gen.usage.completion, output: gen.values as object, validation: { warnings: gen.warnings }, finishedAt: new Date() },
    });
    return { ok: true, data: { ...gen.values, warnings: gen.warnings } };
  } catch (e) {
    await db.aIContentJob.update({ where: { id: job.id }, data: { status: "FAILED", error: (e as Error).message, finishedAt: new Date() } });
    return fail(e);
  }
}
