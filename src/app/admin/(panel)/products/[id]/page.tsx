import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import type { Faq } from "@/lib/products/schema";
import { MISSING_FIELD_LABELS } from "@/lib/products/schema";
import type { SeoReport } from "@/lib/seo/score";
import { aiConfigured } from "@/lib/ai/client";
import { requirePermissionPage } from "@/lib/auth/session";
import { describeTag, getTagOwners } from "@/lib/affiliate/tag-owners";
import { isAmazonLink } from "@/lib/affiliate/marketplace";
import { isFlipkartLink } from "@/lib/flipkart/url";
import { isMyntraLink } from "@/lib/myntra/url";
import { ProductEditor, type EditorProduct } from "./product-editor";

export const metadata = { title: "Edit product" };

export default async function EditProductPage({ params }: PageProps<"/admin/products/[id]">) {
  const { id } = await params;
  const admin = await requirePermissionPage("products");
  // Only owners and admins see affiliate links and whose tag they carry.
  const canSeeLinks = admin.permissions.includes("products.links");
  const p = await db.product.findUnique({
    where: { id },
    include: {
      images: { orderBy: { position: "asc" } },
      specifications: { orderBy: { position: "asc" } },
      affiliateLinks: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      categories: true,
      tags: true,
      seo: true,
      importJobs: { orderBy: { createdAt: "desc" }, take: 10 },
      aiJobs: { orderBy: { createdAt: "desc" }, take: 10 },
      _count: { select: { clicks: true } },
    },
  });
  if (!p) notFound();
  const owners = canSeeLinks ? await getTagOwners() : new Map();
  const amazonLinks = p.affiliateLinks.filter(isAmazonLink);
  const fk = p.affiliateLinks.find(isFlipkartLink) ?? null;
  const my = p.affiliateLinks.find(isMyntraLink) ?? null;

  const [categories, aiReady] = await Promise.all([
    db.category.findMany({
      orderBy: [{ position: "asc" }],
      select: { id: true, name: true, parentId: true },
    }),
    aiConfigured(),
  ]);

  const product: EditorProduct = {
    id: p.id,
    asin: p.asin,
    marketplace: p.marketplace,
    completeness: p.completeness,
    dataSource: p.dataSource,
    missingFields: p.missingFields.map((f) => MISSING_FIELD_LABELS[f] ?? f),
    apiFetchedAt: p.apiFetchedAt?.toISOString() ?? null,
    priceDisplay: p.priceDisplay,
    offerFetchedAt: p.offerFetchedAt?.toISOString() ?? null,
    availabilityText: p.availabilityText,
    sourceFeatures: p.sourceFeatures,
    seoReport: (p.seoIssues as SeoReport | null) ?? null,
    seoScore: p.seoScore,
    clicks: p._count.clicks,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    importJobs: p.importJobs.map((j) => ({
      id: j.id,
      status: j.status,
      createdAt: j.createdAt.toISOString(),
      error: j.error,
      warnings: j.warnings,
    })),
    aiJobs: p.aiJobs.map((j) => ({
      id: j.id,
      kind: j.kind,
      sections: j.sections,
      status: j.status,
      model: j.model,
      createdAt: j.createdAt.toISOString(),
      error: j.error,
    })),
    form: {
      title: p.title,
      slug: p.slug,
      status: p.status,
      language: p.language as "en" | "hi",
      brand: p.brand ?? "",
      manufacturer: p.manufacturer ?? "",
      model: p.model ?? "",
      sourceTitle: p.sourceTitle ?? "",
      shortDescription: p.shortDescription ?? "",
      overview: p.overview ?? "",
      highlights: p.highlights,
      benefits: p.benefits,
      useCases: p.useCases,
      pros: p.pros,
      cons: p.cons,
      faqs: (p.faqs as Faq[] | null) ?? [],
      relatedSearchTerms: p.relatedSearchTerms,
      editorialNote: p.editorialNote ?? "",
      accentColor: p.accentColor ?? "",
      primaryCategoryId: p.primaryCategoryId ?? "",
      categoryIds: p.categories.map((c) => c.categoryId),
      tags: p.tags.map((t) => t.name),
      isFeatured: p.isFeatured,
      isTrending: p.isTrending,
      isRecommended: p.isRecommended,
      images: p.images.map((i) => ({ id: i.id, url: i.url, alt: i.alt ?? "", isPrimary: i.isPrimary, source: i.source })),
      specifications: p.specifications.map((s) => ({
        name: s.name,
        value: s.value,
        group: s.group ?? "",
        source: s.source === "CREATORS_API" ? "CREATORS_API" : "MANUAL",
        verified: s.verified,
      })),
      affiliateLinks: canSeeLinks ? amazonLinks.map((l) => ({ id: l.id, url: l.url, isPrimary: l.isPrimary })) : [],
      flipkartUrl: canSeeLinks ? (fk?.url ?? "") : "",
      myntraUrl: canSeeLinks ? (my?.url ?? "") : "",
      seo: {
        metaTitle: p.seo?.metaTitle ?? "",
        metaDescription: p.seo?.metaDescription ?? "",
        canonicalUrl: p.seo?.canonicalUrl ?? "",
        ogTitle: p.seo?.ogTitle ?? "",
        ogDescription: p.seo?.ogDescription ?? "",
        ogImage: p.seo?.ogImage ?? "",
        focusKeyword: p.seo?.focusKeyword ?? "",
        keywords: p.seo?.keywords ?? [],
        noindex: p.seo?.noindex ?? false,
      },
    },
    canSeeLinks,
    myntra: canSeeLinks && my ? { status: my.status, note: my.statusNote } : null,
    flipkart:
      canSeeLinks && fk
        ? {
            status: fk.status,
            note: fk.statusNote,
            affid: fk.trackingTag,
            pid: fk.externalId,
            priceDisplay: fk.priceDisplay,
            mrpDisplay: fk.mrpDisplay,
            inStock: fk.inStock,
            offerFetchedAt: fk.offerFetchedAt?.toISOString() ?? null,
          }
        : null,
    linkStatus: canSeeLinks
      ? Object.fromEntries(
          amazonLinks.map((l) => [l.id, { status: l.status, note: l.statusNote, tag: l.trackingTag, owner: describeTag(l.trackingTag, owners).owner }]),
        )
      : {},
  };

  return <ProductEditor product={product} categories={categories} aiConfigured={aiReady} />;
}
