import { permanentRedirect } from "next/navigation";
import { db } from "@/lib/db";
import { redirectOrNotFound } from "@/lib/public/data";
import { GuideArticle, guideMetadata, loadGuide } from "@/components/site/guide-article";

export async function generateMetadata({ params }: PageProps<"/gifts/[slug]">) {
  const g = await loadGuide((await params).slug, "GIFT");
  return g ? guideMetadata(g) : {};
}

export default async function GiftPage({ params }: PageProps<"/gifts/[slug]">) {
  const { slug } = await params;
  const g = await loadGuide(slug, "GIFT");
  if (!g) {
    const guide = await db.buyingGuide.findFirst({ where: { slug, kind: "BUYING", status: "PUBLISHED" }, select: { slug: true } });
    if (guide) permanentRedirect(`/guides/${guide.slug}`);
    return redirectOrNotFound(`/gifts/${slug}`);
  }
  return <GuideArticle g={g} />;
}
