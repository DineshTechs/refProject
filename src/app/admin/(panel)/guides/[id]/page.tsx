import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai/client";
import { getSettings } from "@/lib/settings";
import { guideBlockers } from "@/lib/content/editorial";
import { guideGeneration } from "@/lib/content/guide-generation";
import type { Faq } from "@/lib/products/schema";
import { GuideEditor, type GuideEditorValue } from "./guide-editor";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Edit guide" };

export default async function GuideEditPage({ params, searchParams }: PageProps<"/admin/guides/[id]">) {
  const admin = await requirePermissionPage("guides");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const newKind = sp.kind === "gift" ? "GIFT" : "BUYING";
  const isNew = id === "new";
  const [guide, categories, aiReady, ai] = await Promise.all([
    isNew
      ? null
      : db.buyingGuide.findUnique({
          where: { id },
          include: {
            seo: true,
            items: {
              orderBy: { position: "asc" },
              include: { product: { select: { id: true, title: true, asin: true, status: true, images: { where: { isPrimary: true }, select: { url: true }, take: 1 } } } },
            },
          },
        }),
    db.category.findMany({ where: { isActive: true }, select: { id: true, name: true, parentId: true }, orderBy: { name: "asc" } }),
    aiConfigured(),
    getSettings("ai"),
  ]);
  if (!isNew && !guide) notFound();

  const value: GuideEditorValue = guide
    ? {
        title: guide.title,
        slug: guide.slug,
        kind: guide.kind,
        giftType: guide.giftType,
        language: guide.language === "hi" ? "hi" : "en",
        categoryId: guide.categoryId,
        heroImage: guide.heroImage ?? "",
        intro: guide.intro ?? "",
        howToChoose: guide.howToChoose ?? "",
        body: guide.body ?? "",
        faqs: (guide.faqs as Faq[] | null) ?? [],
        items: guide.items.map((i) => ({
          productId: i.productId,
          label: i.label ?? "",
          summary: i.summary ?? "",
          product: { id: i.product.id, title: i.product.title, asin: i.product.asin, status: i.product.status, image: i.product.images[0]?.url ?? null },
        })),
        seo: { metaTitle: guide.seo?.metaTitle ?? "", metaDescription: guide.seo?.metaDescription ?? "", noindex: guide.seo?.noindex ?? false },
      }
    : {
        title: "",
        slug: "",
        kind: newKind,
        giftType: newKind === "GIFT" ? "RECIPIENT" : null,
        language: ai.language,
        categoryId: null,
        heroImage: "",
        intro: "",
        howToChoose: "",
        body: "",
        faqs: [],
        items: [],
        seo: { metaTitle: "", metaDescription: "", noindex: false },
      };

  const generation = guide ? await guideGeneration(guide) : null;

  return (
    <GuideEditor
      // Text that finished after the guide was opened is in the saved guide: start over from that.
      key={generation?.status === "running" ? "writing" : "idle"}
      generation={generation}
      id={guide?.id ?? null}
      status={guide?.status ?? "DRAFT"}
      initial={value}
      categories={categories}
      aiReady={aiReady}
      mayImport={hasPermission(admin, "products")}
      seoScore={guide?.seoScore ?? null}
      seoIssues={(guide?.seoIssues as { message: string }[] | null) ?? []}
      blockers={guide ? await guideBlockers(guide.id) : []}
    />
  );
}
