import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PageForm } from "./page-form";
import { requirePermissionPage } from "@/lib/auth/session";

export const metadata = { title: "Edit page" };

export default async function EditPage({ params }: PageProps<"/admin/pages/[id]">) {
  await requirePermissionPage("pages");
  const { id } = await params;
  if (id === "new") return <PageForm page={null} />;
  const page = await db.page.findUnique({ where: { id }, include: { seo: true } });
  if (!page) notFound();
  return (
    <PageForm
      page={{
        id: page.id,
        title: page.title,
        slug: page.slug,
        type: page.type,
        status: page.status,
        excerpt: page.excerpt ?? "",
        content: page.content,
        coverImage: page.coverImage ?? "",
        metaTitle: page.seo?.metaTitle ?? "",
        metaDescription: page.seo?.metaDescription ?? "",
        noindex: page.seo?.noindex ?? false,
      }}
    />
  );
}
