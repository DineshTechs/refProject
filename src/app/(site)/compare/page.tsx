import Link from "next/link";
import { db } from "@/lib/db";
import { getSiteConfig } from "@/lib/public/data";
import { getProductView } from "@/lib/public/product";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ComparisonTable } from "@/components/site/comparison-table";
import { InlineDisclosure } from "@/components/site/affiliate";

export async function generateMetadata({ searchParams }: PageProps<"/compare">) {
  const sp = await searchParams;
  // Visitor-built comparisons (?ids=) are not indexed; the canonical page is /compare.
  return buildMetadata({ title: "Compare products", path: "/compare", noindex: !!sp.ids, description: "Compare products side by side using verified specifications." });
}

export default async function ComparePage({ searchParams }: PageProps<"/compare">) {
  const sp = await searchParams;
  const ids = typeof sp.ids === "string" ? [...new Set(sp.ids.split(","))].filter((s) => /^[a-z0-9]{10,40}$/i.test(s)).slice(0, 4) : [];
  const [{ baseUrl, compliance }, comparisons] = await Promise.all([
    getSiteConfig(),
    db.comparison.findMany({ where: { status: "PUBLISHED" }, orderBy: [{ viewCount: "desc" }, { publishedAt: "desc" }], take: 30, select: { id: true, title: true, slug: true } }),
  ]);
  const views = (await Promise.all(ids.map((id) => getProductView({ id })))).filter(
    (v): v is NonNullable<typeof v> => !!v && v.product.status === "PUBLISHED",
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Compare" }]} />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight md:text-3xl">Compare products</h1>
      {views.length >= 2 ? (
        <>
          <p className="mb-4 text-sm text-muted-foreground">Rows where the products differ are shown in bold.</p>
          <InlineDisclosure text={compliance.associateStatement} />
          <div className="mt-4">
            <ComparisonTable views={views} disclaimer={compliance.priceDisclaimer} />
          </div>
        </>
      ) : (
        <p className="mb-6 max-w-2xl text-muted-foreground">
          Use the <span className="font-medium">Compare</span> button on any product to add up to 4 products, then open the comparison from the bar at the bottom of
          the screen.
        </p>
      )}
      {comparisons.length ? (
        <section className="mt-10" aria-labelledby="pop-h">
          <h2 id="pop-h" className="mb-3 text-xl font-semibold tracking-tight">
            Popular comparisons
          </h2>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {comparisons.map((c) => (
              <Link key={c.id} href={`/compare/${c.slug}`} className="rounded-xl border p-4 font-medium transition hover:border-primary">
                {c.title}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
