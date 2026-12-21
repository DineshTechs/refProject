import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai/client";
import { comparisonBlockers } from "@/lib/content/editorial";
import { ComparisonEditor } from "./comparison-editor";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Edit comparison" };

export default async function ComparisonEditPage({ params, searchParams }: PageProps<"/admin/comparisons/[id]">) {
  await requirePermissionPage("comparisons");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const c = isNew
    ? null
    : await db.comparison.findUnique({
        where: { id },
        include: {
          seo: true,
          items: {
            orderBy: { position: "asc" },
            include: { product: { select: { id: true, title: true, asin: true, status: true, images: { where: { isPrimary: true }, select: { url: true }, take: 1 } } } },
          },
        },
      });
  if (!isNew && !c) notFound();

  // Allow /admin/comparisons/new?products=a,b to preselect products.
  const preselect = isNew && typeof sp.products === "string" ? sp.products.split(",").slice(0, 4) : [];
  const pre = preselect.length
    ? await db.product.findMany({
        where: { id: { in: preselect } },
        select: { id: true, title: true, asin: true, status: true, images: { where: { isPrimary: true }, select: { url: true }, take: 1 } },
      })
    : [];
  const toPicker = (p: { id: string; title: string; asin: string; status: string; images: { url: string }[] }) => ({
    id: p.id,
    title: p.title,
    asin: p.asin,
    status: p.status,
    image: p.images[0]?.url ?? null,
  });

  return (
    <ComparisonEditor
      id={c?.id ?? null}
      status={c?.status ?? "DRAFT"}
      aiReady={await aiConfigured()}
      blockers={c ? await comparisonBlockers(c.id) : []}
      initial={{
        title: c?.title ?? "",
        slug: c?.slug ?? "",
        summary: c?.summary ?? "",
        verdict: c?.verdict ?? "",
        products: c ? c.items.map((i) => toPicker(i.product)) : pre.map(toPicker),
        seo: { metaTitle: c?.seo?.metaTitle ?? "", metaDescription: c?.seo?.metaDescription ?? "", noindex: c?.seo?.noindex ?? false },
      }}
    />
  );
}
