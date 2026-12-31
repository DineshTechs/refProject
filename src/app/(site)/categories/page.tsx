import Link from "next/link";
import { db } from "@/lib/db";
import { getShownCategories, getSiteConfig } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";

export async function generateMetadata() {
  return buildMetadata({ title: "All categories", path: "/categories", description: "Browse every product category and its subcategories." });
}

export default async function CategoriesPage() {
  const [{ baseUrl }, cats, counts] = await Promise.all([
    getSiteConfig(),
    getShownCategories(),
    db.product.groupBy({ by: ["primaryCategoryId"], where: { status: "PUBLISHED" }, _count: { _all: true } }),
  ]);
  const count = (id: string) => counts.find((c) => c.primaryCategoryId === id)?._count._all ?? 0;
  const top = cats.filter((c) => !c.parentId);
  const childrenOf = (id: string) => cats.filter((c) => c.parentId === id);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Categories" }]} />
      <h1 className="mb-6 text-2xl font-semibold tracking-tight md:text-3xl">All categories</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {top.map((c) => (
          <div key={c.id} className="rounded-xl border p-5">
            <Link href={`/category/${c.slug}`} className="text-lg font-semibold hover:text-primary">
              {c.name}
            </Link>
            {count(c.id) ? <span className="ml-2 text-sm text-muted-foreground">({count(c.id)})</span> : null}
            {childrenOf(c.id).length ? (
              <ul className="mt-3 space-y-1.5 text-sm">
                {childrenOf(c.id).map((ch) => (
                  <li key={ch.id}>
                    <Link href={`/category/${ch.slug}`} className="text-muted-foreground hover:text-foreground hover:underline">
                      {ch.name}
                    </Link>
                    {childrenOf(ch.id).length ? (
                      <ul className="mt-1 ml-4 space-y-1">
                        {childrenOf(ch.id).map((g) => (
                          <li key={g.id}>
                            <Link href={`/category/${g.slug}`} className="text-muted-foreground hover:underline">
                              {g.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
