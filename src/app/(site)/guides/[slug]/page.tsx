import { permanentRedirect } from "next/navigation";
import { db } from "@/lib/db";
import { redirectOrNotFound } from "@/lib/public/data";
import { GuideArticle, guideMetadata, loadGuide } from "@/components/site/guide-article";

export async function generateMetadata({ params }: PageProps<"/guides/[slug]">) {
  const g = await loadGuide((await params).slug, "BUYING");
  return g ? guideMetadata(g) : {};
}

export default async function GuidePage({ params }: PageProps<"/guides/[slug]">) {
  const { slug } = await params;
  const g = await loadGuide(slug, "BUYING");
  if (!g) {
    // A gift page lives under /gifts.
    const gift = await db.buyingGuide.findFirst({ where: { slug, kind: "GIFT", status: "PUBLISHED" }, select: { slug: true } });
    if (gift) permanentRedirect(`/gifts/${gift.slug}`);
    return redirectOrNotFound(`/guides/${slug}`);
  }
  return <GuideArticle g={g} />;
}
