import Link from "next/link";
import { db } from "@/lib/db";
import { emptySections, getSiteConfig } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Pagination } from "@/components/site/pagination";
import { formatDate } from "@/lib/format";

const PER_PAGE = 18;

export async function generateMetadata({ searchParams }: PageProps<"/guides">) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  return buildMetadata({ noindex: (await emptySections()).includes("/guides"),
    title: `Buying guides${page > 1 ? ` – Page ${page}` : ""}`,
    path: `/guides${page > 1 ? `?page=${page}` : ""}`,
    description: "Practical buying guides that explain what matters before you buy.",
  });
}

export default async function GuidesIndex({ searchParams }: PageProps<"/guides">) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const [{ baseUrl }, total, guides] = await Promise.all([
    getSiteConfig(),
    db.buyingGuide.count({ where: { status: "PUBLISHED", kind: "BUYING" } }),
    db.buyingGuide.findMany({
      where: { status: "PUBLISHED", kind: "BUYING" },
      orderBy: { publishedAt: "desc" },
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      select: { id: true, title: true, slug: true, intro: true, updatedAt: true, category: { select: { name: true } }, _count: { select: { items: true } } },
    }),
  ]);
  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Buying guides" }]} />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight md:text-3xl">Buying guides</h1>
      <p className="mb-6 max-w-2xl text-muted-foreground">What to look for, explained in plain language, with options that fit different needs.</p>
      {guides.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-muted-foreground">No guides published yet.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {guides.map((g) => (
            <Link key={g.id} href={`/guides/${g.slug}`} className="group flex flex-col rounded-xl border p-5 transition hover:shadow-md">
              {g.category ? <div className="text-xs text-muted-foreground">{g.category.name}</div> : null}
              <h2 className="mt-1 font-semibold group-hover:text-primary">{g.title}</h2>
              {g.intro ? <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{g.intro.replace(/[#*_>[\]()]/g, "")}</p> : null}
              <div className="mt-auto pt-3 text-xs text-muted-foreground">
                {g._count.items} products · Updated {formatDate(g.updatedAt)}
              </div>
            </Link>
          ))}
        </div>
      )}
      <Pagination page={page} pageCount={Math.ceil(total / PER_PAGE)} basePath="/guides" />
    </div>
  );
}
