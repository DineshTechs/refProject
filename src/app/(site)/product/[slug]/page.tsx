import { getProductView } from "@/lib/public/product";
import { getSiteConfig, redirectOrNotFound } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { ProductView } from "@/components/site/product-view";

async function load(slug: string) {
  const v = await getProductView({ slug });
  if (!v || v.product.status !== "PUBLISHED") return null;
  return v;
}

export async function generateMetadata({ params }: PageProps<"/product/[slug]">) {
  const { slug } = await params;
  const v = await load(slug);
  if (!v) return {};
  const p = v.product;
  return buildMetadata({
    title: p.seo?.metaTitle || p.title,
    absoluteTitle: !!p.seo?.metaTitle,
    description: p.seo?.metaDescription || p.shortDescription,
    path: `/product/${p.slug}`,
    canonical: p.seo?.canonicalUrl,
    image: p.seo?.ogImage || v.images[0]?.url,
    ogTitle: p.seo?.ogTitle,
    ogDescription: p.seo?.ogDescription,
    noindex: p.seo?.noindex,
  });
}

export default async function ProductPage({ params }: PageProps<"/product/[slug]">) {
  const { slug } = await params;
  const v = await load(slug);
  if (!v) return redirectOrNotFound(`/product/${slug}`);
  const { baseUrl } = await getSiteConfig();
  return <ProductView v={v} baseUrl={baseUrl} />;
}
