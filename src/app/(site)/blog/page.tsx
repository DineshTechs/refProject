import Link from "next/link";
import { db } from "@/lib/db";
import { emptySections, getSiteConfig } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Pagination } from "@/components/site/pagination";
import { formatDate } from "@/lib/format";

const PER_PAGE = 12;

export async function generateMetadata({ searchParams }: PageProps<"/blog">) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  return buildMetadata({ noindex: (await emptySections()).includes("/blog"), title: `Blog${page > 1 ? ` – Page ${page}` : ""}`, path: `/blog${page > 1 ? `?page=${page}` : ""}` });
}

export default async function BlogIndex({ searchParams }: PageProps<"/blog">) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const where = { type: "BLOG" as const, status: "PUBLISHED" as const };
  const [{ baseUrl }, total, posts] = await Promise.all([
    getSiteConfig(),
    db.page.count({ where }),
    db.page.findMany({ where, orderBy: { publishedAt: "desc" }, skip: (page - 1) * PER_PAGE, take: PER_PAGE, select: { id: true, title: true, slug: true, excerpt: true, coverImage: true, publishedAt: true } }),
  ]);
  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Blog" }]} />
      <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-3xl">Blog</h1>
      {posts.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-muted-foreground">No posts published yet.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {posts.map((p) => (
            <Link key={p.id} href={`/blog/${p.slug}`} className="group overflow-hidden rounded-xl border transition hover:shadow-md">
              {p.coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.coverImage} alt="" loading="lazy" className="aspect-[2/1] w-full object-cover" />
              ) : null}
              <div className="p-5">
                <h2 className="font-semibold group-hover:text-primary">{p.title}</h2>
                {p.excerpt ? <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{p.excerpt}</p> : null}
                <div className="mt-3 text-xs text-muted-foreground">{formatDate(p.publishedAt)}</div>
              </div>
            </Link>
          ))}
        </div>
      )}
      <Pagination page={page} pageCount={Math.ceil(total / PER_PAGE)} basePath="/blog" />
    </div>
  );
}
