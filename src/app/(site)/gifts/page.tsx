import Link from "next/link";
import { Gift } from "lucide-react";
import { db } from "@/lib/db";
import { emptySections, getSiteConfig } from "@/lib/public/data";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { JsonLd } from "@/components/site/json-ld";
import { GIFT_TYPE_LABELS } from "@/lib/content/guide-path";

export async function generateMetadata() {
  const { site } = await getSiteConfig();
  return buildMetadata({ noindex: (await emptySections()).includes("/gifts"),
    title: "Gift ideas for every person and occasion",
    path: "/gifts",
    description: `Gift ideas for her, for him, for parents and kids, and for birthdays, anniversaries, Diwali and more, from the ${site.name} editors.`,
  });
}

const ORDER = ["RECIPIENT", "OCCASION", "INTEREST"] as const;

export default async function GiftsIndex() {
  const [{ baseUrl }, pages] = await Promise.all([
    getSiteConfig(),
    db.buyingGuide.findMany({
      where: { kind: "GIFT", status: "PUBLISHED" },
      orderBy: [{ publishedAt: "desc" }],
      select: {
        id: true,
        title: true,
        slug: true,
        intro: true,
        giftType: true,
        items: { where: { product: { status: "PUBLISHED" } }, select: { id: true } },
      },
    }),
  ]);
  const groups = ORDER.map((type) => ({ type, pages: pages.filter((p) => (p.giftType ?? "RECIPIENT") === type) })).filter((g) => g.pages.length);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "Gift ideas",
          itemListElement: pages.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${baseUrl}/gifts/${p.slug}`, name: p.title })),
        }}
      />
      <Breadcrumbs baseUrl={baseUrl} items={[{ name: "Gift ideas" }]} />
      <h1 className="mb-2 text-2xl font-semibold tracking-tight md:text-3xl">Gift ideas</h1>
      <p className="mb-8 max-w-2xl text-muted-foreground">
        Thoughtful gift suggestions by person, occasion and interest. Every idea links to the product page so you can check the details before you buy.
      </p>
      {groups.length === 0 ? (
        <p className="rounded-xl border p-8 text-center text-muted-foreground">No gift guides published yet.</p>
      ) : (
        <div className="space-y-10">
          {groups.map((g) => (
            <section key={g.type} aria-labelledby={`h-${g.type}`}>
              <h2 id={`h-${g.type}`} className="mb-4 text-xl font-semibold tracking-tight">
                {GIFT_TYPE_LABELS[g.type]}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {g.pages.map((p) => (
                  <Link key={p.id} href={`/gifts/${p.slug}`} className="group flex flex-col rounded-xl border p-5 transition hover:shadow-md">
                    <Gift className="size-5 text-primary" aria-hidden />
                    <h3 className="mt-2 font-semibold group-hover:text-primary">{p.title}</h3>
                    {p.intro ? <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{p.intro.replace(/[#*_>[\]()]/g, "")}</p> : null}
                    <div className="mt-auto pt-3 text-xs text-muted-foreground">{p.items.length} gift ideas</div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
