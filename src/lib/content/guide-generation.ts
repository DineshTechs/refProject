import "server-only";
import type { GuideGenerated } from "@/lib/ai/guide-content";
import { saveGuide } from "@/lib/content/editorial";
import { db } from "@/lib/db";

/**
 * AI text for a guide written from the editor ("guide_full" jobs). The editor
 * may be left while the AI writes, so the text is kept in the job, saved into
 * the guide when that is still empty, and otherwise offered when it is opened.
 */

/** A job older than this died with its server. */
const MAX_RUN_MS = 10 * 60_000;
/** Text not used within this time is no longer offered. */
const OFFER_MS = 7 * 24 * 60 * 60_000;

export type GuideGeneration = { status: "running" } | { status: "ready"; values: GuideGenerated; warnings: string[] } | { status: "failed"; error: string } | null;

export async function guidesBeingWritten(): Promise<Set<string>> {
  const jobs = await db.aIContentJob.findMany({
    where: { kind: "guide_full", status: "RUNNING", createdAt: { gt: new Date(Date.now() - MAX_RUN_MS) }, guideId: { not: null } },
    select: { guideId: true },
  });
  return new Set(jobs.map((j) => j.guideId!));
}

/** The latest AI text of a guide, when the guide has not been saved since. */
export async function guideGeneration(guide: { id: string; updatedAt: Date }): Promise<GuideGeneration> {
  const job = await db.aIContentJob.findFirst({ where: { kind: "guide_full", guideId: guide.id }, orderBy: { createdAt: "desc" } });
  if (!job) return null;
  if (job.status === "RUNNING") return Date.now() - job.createdAt.getTime() < MAX_RUN_MS ? { status: "running" } : null;
  if (!job.finishedAt || job.finishedAt <= guide.updatedAt || Date.now() - job.finishedAt.getTime() > OFFER_MS) return null;
  if (job.status === "FAILED") return { status: "failed", error: job.error ?? "The AI could not write this guide." };
  if (job.status !== "COMPLETED" || !job.output) return null;
  return { status: "ready", values: job.output as unknown as GuideGenerated, warnings: (job.validation as { warnings?: string[] } | null)?.warnings ?? [] };
}

/** Saves AI text into a guide that has no text yet. Text someone wrote is never replaced. */
export async function fillEmptyGuide(id: string, v: GuideGenerated) {
  const g = await db.buyingGuide.findUnique({ where: { id }, include: { seo: true, items: { orderBy: { position: "asc" } } } });
  if (!g || g.intro || g.howToChoose || g.body) return;
  await saveGuide(id, {
    title: g.title,
    slug: g.slug,
    kind: g.kind,
    giftType: g.giftType,
    language: g.language,
    categoryId: g.categoryId,
    heroImage: g.heroImage ?? "",
    intro: v.intro,
    howToChoose: v.howToChoose,
    body: v.body,
    faqs: v.faqs,
    items: g.items.map((i) => {
      const written = v.items.find((x) => x.productId === i.productId);
      return { productId: i.productId, label: written?.label ?? i.label ?? "", summary: written?.summary ?? i.summary ?? "" };
    }),
    seo: { metaTitle: v.metaTitle, metaDescription: v.metaDescription, noindex: g.seo?.noindex ?? false },
  });
}
