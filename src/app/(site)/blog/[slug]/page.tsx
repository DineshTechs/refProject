import { getSiteConfig, redirectOrNotFound } from "@/lib/public/data";
import { getPublishedPage } from "@/lib/public/pages";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Markdown } from "@/components/site/markdown";
import { publisherRef } from "@/lib/seo/entities";
import { JsonLd } from "@/components/site/json-ld";
import { formatDate } from "@/lib/format";

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">) {
  const p = await getPublishedPage((await params).slug, "BLOG");
  if (!p) return {};
  return buildMetadata({
    title: p.seo?.metaTitle || p.title,
    absoluteTitle: !!p.seo?.metaTitle,
    description: p.seo?.metaDescription || p.excerpt,
    path: `/blog/${p.slug}`,
    image: p.coverImage,
    noindex: p.seo?.noindex,
    type: "article",
    publishedTime: p.publishedAt,
    modifiedTime: p.updatedAt,
  });
}

export default async function BlogPost({ params }: PageProps<"/blog/[slug]">) {
  const { slug } = await params;
  const p = await getPublishedPage(slug, "BLOG");
  if (!p) return redirectOrNotFound(`/blog/${slug}`);
  const [{ baseUrl }, publisher] = await Promise.all([getSiteConfig(), publisherRef()]);
  return (
    <article className="mx-auto max-w-3xl px-4 py-6">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: p.title,
          url: `${baseUrl}/blog/${p.slug}`,
          datePublished: p.publishedAt?.toISOString(),
          dateModified: p.updatedAt.toISOString(),
          ...(p.coverImage ? { image: [p.coverImage] } : {}),
          author: publisher,
          publisher,
          mainEntityOfPage: `${baseUrl}/blog/${p.slug}`,
          ...(p.excerpt ? { description: p.excerpt } : {}),
        }}
      />
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Blog", href: "/blog" }, { name: p.title }]} />
      <h1 className="mb-2 text-2xl leading-tight font-semibold tracking-tight md:text-4xl">{p.title}</h1>
      <p className="mb-6 text-sm text-muted-foreground">{formatDate(p.publishedAt)}</p>
      {p.coverImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.coverImage} alt="" className="mb-6 w-full rounded-xl object-cover" />
      ) : null}
      <Markdown>{p.content}</Markdown>
    </article>
  );
}
