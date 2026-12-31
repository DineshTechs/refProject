import Link from "next/link";
import { cookies } from "next/headers";
import { after } from "next/server";
import { isBot } from "@/lib/analytics/track";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getShownCategories, getSiteConfig } from "@/lib/public/data";
import { requestInfo } from "@/lib/request";
import { searchProducts, type SearchSort } from "@/lib/public/search";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ProductGrid } from "@/components/site/product-card";
import { Pagination } from "@/components/site/pagination";
import { SearchBox } from "@/components/site/search-box";
import { CompareToggle } from "@/components/site/compare-tray";

export async function generateMetadata({ searchParams }: PageProps<"/search">) {
  const q = (await searchParams).q;
  // Internal search result pages are not indexed.
  return buildMetadata({ title: typeof q === "string" && q ? `Search: ${q.slice(0, 60)}` : "Search", path: "/search", noindex: true });
}

const SORTS: [SearchSort, string][] = [
  ["relevance", "Most relevant"],
  ["newest", "Newest"],
  ["az", "A–Z"],
];

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 120) : "";
  const category = typeof sp.category === "string" ? sp.category : undefined;
  const brand = typeof sp.brand === "string" ? sp.brand.slice(0, 80) : undefined;
  const sort = (SORTS.find(([k]) => k === sp.sort)?.[0] ?? (q ? "relevance" : "newest")) as SearchSort;
  const page = Math.max(1, Number(sp.page) || 1);

  const [{ baseUrl }, cats, res] = await Promise.all([getSiteConfig(), getShownCategories(), searchProducts({ q, categorySlug: category, brand, sort, page })]);
  // Recorded to learn what visitors look for, so not for bots or the site's own team.
  if (q && page === 1 && !isBot((await requestInfo()).userAgent) && !(await cookies()).has(SESSION_COOKIE)) {
    after(() => db.searchQuery.create({ data: { query: q.toLowerCase().slice(0, 120), resultCount: res.total } }).catch(() => undefined));
  }

  const link = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q: q || undefined, category, brand, sort: sort === "relevance" ? undefined : sort, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/search?${p.toString()}`;
  };
  const topCats = cats.filter((c) => !c.parentId);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Search" }]} />
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{q ? <>Results for &ldquo;{q}&rdquo;</> : "Browse all products"}</h1>
      <SearchBox key={q} defaultValue={q} className="mb-6 max-w-xl" />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <aside className="space-y-6 text-sm">
          <div>
            <div className="mb-2 font-semibold">Category</div>
            <ul className="space-y-1">
              <li>
                <Link href={link({ category: undefined, page: undefined })} className={!category ? "font-semibold text-primary" : "hover:underline"}>
                  All categories
                </Link>
              </li>
              {topCats.map((c) => (
                <li key={c.id}>
                  <Link href={link({ category: c.slug, page: undefined })} className={category === c.slug ? "font-semibold text-primary" : "hover:underline"}>
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          {res.brands.length ? (
            <div>
              <div className="mb-2 font-semibold">Brand</div>
              <ul className="space-y-1">
                <li>
                  <Link href={link({ brand: undefined, page: undefined })} className={!brand ? "font-semibold text-primary" : "hover:underline"}>
                    All brands
                  </Link>
                </li>
                {res.brands.map((b) => (
                  <li key={b.brand}>
                    <Link href={link({ brand: b.brand, page: undefined })} className={brand?.toLowerCase() === b.brand.toLowerCase() ? "font-semibold text-primary" : "hover:underline"}>
                      {b.brand} <span className="text-muted-foreground">({b.count})</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {res.total} result{res.total === 1 ? "" : "s"}
            </span>
            <div className="flex gap-3">
              {SORTS.filter(([k]) => q || k !== "relevance").map(([k, label]) => (
                <Link key={k} href={link({ sort: k === "relevance" ? undefined : k, page: undefined })} className={k === sort ? "font-semibold text-primary" : "hover:underline"}>
                  {label}
                </Link>
              ))}
            </div>
          </div>
          {res.products.length ? (
            <ProductGrid products={res.products} compare={(p) => <CompareToggle id={p.id} title={p.title} />} />
          ) : (
            <div className="rounded-xl border p-8 text-center">
              <p className="font-medium">No products found.</p>
              <p className="mt-1 text-sm text-muted-foreground">Try fewer words, check the spelling, or browse by category.</p>
            </div>
          )}
          <Pagination page={res.page} pageCount={res.pageCount} basePath="/search" params={{ q: q || undefined, category, brand, sort: sort === "relevance" ? undefined : sort }} />
        </div>
      </div>
    </div>
  );
}
