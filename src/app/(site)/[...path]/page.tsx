import { getSiteConfig, redirectOrNotFound } from "@/lib/public/data";
import { getPublishedPage } from "@/lib/public/pages";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Markdown } from "@/components/site/markdown";
import { formatDate } from "@/lib/format";

/**
 * Catch-all for single-segment CMS pages (about, privacy-policy, …). Any other
 * unknown path is checked against admin redirects before showing the 404 page.
 */
async function load(path: string[]) {
  if (path.length !== 1) return null;
  return getPublishedPage(decodeURIComponent(path[0]));
}

export async function generateMetadata({ params }: PageProps<"/[...path]">) {
  const page = await load((await params).path);
  if (!page) return { title: "Page not found", robots: { index: false } };
  return buildMetadata({
    title: page.seo?.metaTitle || page.title,
    absoluteTitle: !!page.seo?.metaTitle,
    description: page.seo?.metaDescription || page.excerpt,
    path: `/${page.slug}`,
    noindex: page.seo?.noindex,
  });
}

export default async function CmsPage({ params }: PageProps<"/[...path]">) {
  const { path } = await params;
  const page = await load(path);
  if (!page) return redirectOrNotFound(`/${path.map(encodeURIComponent).join("/")}`);
  const { baseUrl } = await getSiteConfig();
  return (
    <article className="mx-auto max-w-3xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: page.title }]} />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight md:text-3xl">{page.title}</h1>
      {page.type === "LEGAL" ? <p className="mb-6 text-sm text-muted-foreground">Last updated {formatDate(page.updatedAt)}</p> : null}
      <Markdown>{page.content}</Markdown>
    </article>
  );
}
