import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/admin/page-header";
import { CategoryForm } from "./category-form";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Edit category" };

export default async function CategoryEditPage({ params }: PageProps<"/admin/categories/[id]">) {
  await requirePermissionPage("categories");
  const { id } = await params;
  const isNew = id === "new";
  const cat = isNew
    ? null
    : await db.category.findUnique({
        where: { id },
        include: {
          seo: true,
          relatedTo: { select: { id: true } },
          products: { include: { product: { select: { id: true, title: true, status: true } } }, take: 200 },
        },
      });
  if (!isNew && !cat) notFound();
  const all = await db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });

  return (
    <>
      <PageHeader title={isNew ? "New category" : `Edit: ${cat!.name}`} />
      <CategoryForm
        categories={all.filter((c) => c.id !== id)}
        initial={
          cat
            ? {
                id: cat.id,
                name: cat.name,
                slug: cat.slug,
                parentId: cat.parentId ?? "",
                description: cat.description ?? "",
                imageUrl: cat.imageUrl ?? "",
                imageAlt: cat.imageAlt ?? "",
                position: cat.position,
                isFeatured: cat.isFeatured,
                isActive: cat.isActive,
                keywords: cat.keywords.join(", "),
                relatedIds: cat.relatedTo.map((r) => r.id),
                metaTitle: cat.seo?.metaTitle ?? "",
                metaDescription: cat.seo?.metaDescription ?? "",
                noindex: cat.seo?.noindex ?? false,
                products: cat.products.map((p) => ({ id: p.product.id, title: p.product.title, status: p.product.status, isFeatured: p.isFeatured })),
              }
            : null
        }
      />
    </>
  );
}
