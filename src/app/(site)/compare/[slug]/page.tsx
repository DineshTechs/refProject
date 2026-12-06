import { db } from "@/lib/db";
import { getSiteConfig, redirectOrNotFound } from "@/lib/public/data";
import { getProductView } from "@/lib/public/product";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Markdown } from "@/components/site/markdown";
import { ComparisonTable } from "@/components/site/comparison-table";
import { InlineDisclosure } from "@/components/site/affiliate";
import { publisherRef } from "@/lib/seo/entities";
import { JsonLd } from "@/components/site/json-ld";
import { formatDate } from "@/lib/format";

async function load(slug: string) {
  return db.comparison.findFirst({
    where: { slug, status: "PUBLISHED" },
    include: { seo: true, items: { orderBy: { position: "asc" }, select: { productId: true } } },
  });
}

export async function generateMetadata({ params }: PageProps<"/compare/[slug]">) {
  const c = await load((await params).slug);
  if (!c) return {};
  return buildMetadata({
    title: c.seo?.metaTitle || c.title,
    absoluteTitle: !!c.seo?.metaTitle,
    description: c.seo?.metaDescription || c.summary?.slice(0, 160),
    path: `/compare/${c.slug}`,
    noindex: c.seo?.noindex,
    type: "article",
    publishedTime: c.publishedAt,
    modifiedTime: c.updatedAt,
  });
}

export default async function ComparisonPage({ params }: PageProps<"/compare/[slug]">) {
  const { slug } = await params;
  const c = await load(slug);
  if (!c) return redirectOrNotFound(`/compare/${slug}`);
  const [{ baseUrl, compliance }, publisher, views] = await Promise.all([
    getSiteConfig(),
    publisherRef(),
    Promise.all(c.items.map((i) => getProductView({ id: i.productId }))),
  ]);
  const visible = views.filter((v): v is NonNullable<typeof v> => !!v && v.product.status === "PUBLISHED");
  if (visible.length < 2) return redirectOrNotFound(`/compare/${slug}`);

  return (
    <article className="mx-auto max-w-6xl px-4 py-6">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: c.title,
          url: `${baseUrl}/compare/${c.slug}`,
          datePublished: c.publishedAt?.toISOString(),
          dateModified: c.updatedAt.toISOString(),
          author: publisher,
          publisher,
          mainEntityOfPage: `${baseUrl}/compare/${c.slug}`,
          about: visible.map((v) => ({ "@type": "Product", name: v.product.title, url: `${baseUrl}/product/${v.product.slug}` })),
        }}
      />
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Compare", href: "/compare" }, { name: c.title }]} />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight md:text-3xl">{c.title}</h1>
      <p className="mb-4 text-sm text-muted-foreground">Updated {formatDate(c.updatedAt)}</p>
      <InlineDisclosure text={`${compliance.associateStatement} ${compliance.disclosureText}`} />
      {c.summary ? <Markdown className="my-6">{c.summary}</Markdown> : null}
      <ComparisonTable views={visible} disclaimer={compliance.priceDisclaimer} />
      {c.verdict ? (
        <section aria-labelledby="verdict-h" className="mt-8">
          <h2 id="verdict-h" className="mb-2 text-xl font-semibold tracking-tight">
            Which one should you choose?
          </h2>
          <Markdown>{c.verdict}</Markdown>
        </section>
      ) : null}
      <p className="mt-8 text-xs text-muted-foreground">Comparison based on published specifications, not hands-on testing. {compliance.independenceStatement}</p>
    </article>
  );
}
