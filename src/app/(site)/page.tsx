import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { db } from "@/lib/db";
import { getCategoryTree, getSiteConfig, listProducts, productCardSelect, toCards } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { ProductGrid } from "@/components/site/product-card";
import { SearchBox } from "@/components/site/search-box";
import { NewsletterForm } from "@/components/site/forms";
import { JsonLd } from "@/components/site/json-ld";
import { CompareToggle } from "@/components/site/compare-tray";
import type { HomepageSection } from "@prisma/client";

export async function generateMetadata() {
  const { site } = await getSiteConfig();
  const meta = await buildMetadata({ title: `${site.name} – ${site.tagline}`, absoluteTitle: true, path: "/" });
  // Search engine HTML-tag verification (values saved in Website Settings). A pasted full meta tag also works.
  const tokenOf = (v: string) => v.match(/content="([^"]+)"/)?.[1] ?? v.trim();
  const google = tokenOf(site.gscVerification);
  const bing = tokenOf(site.bingVerification);
  if (!google && !bing) return meta;
  return { ...meta, verification: { ...(google ? { google } : {}), ...(bing ? { other: { "msvalidate.01": bing } } : {}) } };
}

function SectionShell({ s, href, children }: { s: HomepageSection; href?: string; children: React.ReactNode }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-8" aria-labelledby={`sec-${s.id}`}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 id={`sec-${s.id}`} className="text-xl font-semibold tracking-tight md:text-2xl">
            {s.title}
          </h2>
          {s.subtitle ? <p className="text-sm text-muted-foreground">{s.subtitle}</p> : null}
        </div>
        {href ? (
          <Link href={href} className="flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
            View all <ArrowRight className="size-4" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Trending: products flagged by editors, topped up with the most-visited products of the last 14 days. */
async function trending(limit: number) {
  const flagged = await listProducts({ where: { isTrending: true }, take: limit, orderBy: { updatedAt: "desc" } });
  if (flagged.length >= limit) return flagged;
  const since = new Date(Date.now() - 14 * 86400_000);
  const top = await db.pageView.groupBy({
    by: ["entityId"],
    where: { pageType: "product", createdAt: { gte: since }, entityId: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { entityId: "desc" } },
    take: limit * 2,
  });
  const ids = top.map((t) => t.entityId!).filter((id) => !flagged.some((f) => f.id === id));
  if (!ids.length) return flagged;
  const rows = await db.product.findMany({ where: { id: { in: ids }, status: "PUBLISHED" }, select: productCardSelect });
  const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r);
  return [...flagged, ...(await toCards(ordered))].slice(0, limit);
}

async function renderSection(s: HomepageSection) {
  const limit = Math.max(1, Math.min(s.limit || 8, 24));
  const grid = async (items: Awaited<ReturnType<typeof listProducts>>, href?: string) =>
    items.length ? (
      <SectionShell s={s} href={href}>
        <ProductGrid products={items} compare={(p) => <CompareToggle id={p.id} title={p.title} />} />
      </SectionShell>
    ) : null;

  switch (s.type) {
    case "HERO": {
      const { site } = await getSiteConfig();
      return (
        <section className="border-b bg-gradient-to-b from-primary/5 to-transparent">
          <div className="mx-auto max-w-4xl px-4 py-14 text-center md:py-20">
            <h1 className="text-3xl font-semibold tracking-tight md:text-5xl">{s.title || site.name}</h1>
            {s.subtitle ? <p className="mx-auto mt-4 max-w-2xl text-muted-foreground md:text-lg">{s.subtitle}</p> : null}
            <SearchBox className="mx-auto mt-8 max-w-xl" />
          </div>
        </section>
      );
    }
    case "FEATURED_CATEGORIES": {
      const cats = await getCategoryTree();
      const featured = cats.filter((c) => c.isFeatured);
      const list = (featured.length ? featured : cats.filter((c) => !c.parentId)).slice(0, limit);
      if (!list.length) return null;
      return (
        <SectionShell s={s} href="/categories">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {list.map((c) => (
              <Link key={c.id} href={`/category/${c.slug}`} className="flex items-center gap-3 rounded-xl border p-4 transition hover:border-primary hover:shadow-sm">
                {c.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.imageUrl} alt={c.imageAlt ?? ""} className="size-10 rounded object-cover" loading="lazy" />
                ) : null}
                <span className="font-medium">{c.name}</span>
              </Link>
            ))}
          </div>
        </SectionShell>
      );
    }
    case "TRENDING_PRODUCTS":
      return grid(await trending(limit));
    case "RECENT_PRODUCTS":
      return grid(await listProducts({ take: limit, orderBy: { publishedAt: "desc" } }), "/search?sort=newest");
    case "RECOMMENDED_PRODUCTS":
      return grid(await listProducts({ where: { isRecommended: true }, take: limit, orderBy: { updatedAt: "desc" } }));
    case "LATEST_GUIDES": {
      const guides = await db.buyingGuide.findMany({
        where: { status: "PUBLISHED", kind: "BUYING" },
        orderBy: { publishedAt: "desc" },
        take: limit,
        select: { id: true, title: true, slug: true, intro: true, heroImage: true, category: { select: { name: true } } },
      });
      if (!guides.length) return null;
      return (
        <SectionShell s={s} href="/guides">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {guides.map((g) => (
              <Link key={g.id} href={`/guides/${g.slug}`} className="group rounded-xl border p-5 transition hover:shadow-md">
                {g.category ? <div className="text-xs text-muted-foreground">{g.category.name}</div> : null}
                <h3 className="mt-1 font-semibold group-hover:text-primary">{g.title}</h3>
                {g.intro ? <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{g.intro.replace(/[#*_>[\]()]/g, "")}</p> : null}
              </Link>
            ))}
          </div>
        </SectionShell>
      );
    }
    case "POPULAR_COMPARISONS": {
      const comps = await db.comparison.findMany({
        where: { status: "PUBLISHED" },
        orderBy: [{ viewCount: "desc" }, { publishedAt: "desc" }],
        take: limit,
        select: { id: true, title: true, slug: true },
      });
      if (!comps.length) return null;
      return (
        <SectionShell s={s} href="/compare">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {comps.map((c) => (
              <Link key={c.id} href={`/compare/${c.slug}`} className="rounded-xl border p-4 font-medium transition hover:border-primary">
                {c.title}
              </Link>
            ))}
          </div>
        </SectionShell>
      );
    }
    case "NEWSLETTER":
      return (
        <section className="mx-auto max-w-7xl px-4 py-8">
          <div className="flex flex-col items-start gap-4 rounded-2xl border bg-muted/40 p-6 md:flex-row md:items-center md:justify-between md:p-8">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">{s.title}</h2>
              {s.subtitle ? <p className="mt-1 text-sm text-muted-foreground">{s.subtitle}</p> : null}
            </div>
            <NewsletterForm />
          </div>
        </section>
      );
    default:
      return null;
  }
}

export default async function HomePage() {
  const [{ site, baseUrl }, sections] = await Promise.all([
    getSiteConfig(),
    db.homepageSection.findMany({ where: { enabled: true }, orderBy: { position: "asc" } }),
  ]);
  const rendered = await Promise.all(sections.map(renderSection));
  return (
    <>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: site.name,
            url: baseUrl,
            potentialAction: { "@type": "SearchAction", target: `${baseUrl}/search?q={search_term_string}`, "query-input": "required name=search_term_string" },
          },
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: site.organizationName || site.name,
            url: baseUrl,
            ...(site.logoUrl ? { logo: site.logoUrl } : {}),
            ...(Object.values(site.social).some(Boolean) ? { sameAs: Object.values(site.social).filter(Boolean) } : {}),
          },
        ]}
      />
      {rendered.map((node, i) => (
        <div key={sections[i].id}>{node}</div>
      ))}
    </>
  );
}
