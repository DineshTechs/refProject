import Link from "next/link";
import { ImageOff } from "lucide-react";
import { db } from "@/lib/db";
import { STORE_LABEL, storeOfMarketplace } from "@/lib/affiliate/ids";
import { isAmazonLink } from "@/lib/affiliate/marketplace";
import { getLinkRoutes } from "@/lib/affiliate/routes";
import { isFlipkartLink } from "@/lib/flipkart/url";
import { showsMyntra } from "@/lib/affiliate/route";
import { isMyntraLink } from "@/lib/myntra/url";
import type { StoreKey } from "@/lib/public/price-compare";
import { budgetOf, formatBudget } from "@/lib/guides/topic";
import { categoryTrail, getSiteConfig, toCard, productCardSelect } from "@/lib/public/data";
import { guidePath } from "@/lib/content/guide-path";
import { buildMetadata } from "@/lib/seo/metadata";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Markdown } from "@/components/site/markdown";
import { publisherRef } from "@/lib/seo/entities";
import { JsonLd } from "@/components/site/json-ld";
import { BuyButton, InlineDisclosure } from "@/components/site/affiliate";
import { appLinkUrl } from "@/lib/affiliate/app-link";
import { formatDate } from "@/lib/format";
import type { Faq } from "@/lib/products/schema";

/** Loads a published buying guide or gift page (both are BuyingGuide rows). */
export async function loadGuide(slug: string, kind: "BUYING" | "GIFT") {
  return db.buyingGuide.findFirst({
    where: { slug, status: "PUBLISHED", kind },
    include: {
      seo: true,
      items: {
        where: { product: { status: "PUBLISHED" } },
        orderBy: { position: "asc" },
        include: {
          product: {
            select: {
              ...productCardSelect,
              affiliateLinks: { where: { status: { not: "BROKEN" } }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, marketplace: true, url: true, asin: true, trackingTag: true } },
            },
          },
        },
      },
    },
  });
}

export async function guideMetadata(g: NonNullable<Awaited<ReturnType<typeof loadGuide>>>) {
  return buildMetadata({
    title: g.seo?.metaTitle || g.title,
    absoluteTitle: !!g.seo?.metaTitle,
    description: g.seo?.metaDescription || g.intro?.slice(0, 160),
    path: guidePath(g),
    image: g.heroImage,
    noindex: g.seo?.noindex,
    type: "article",
    publishedTime: g.publishedAt,
    modifiedTime: g.updatedAt,
  });
}

export async function GuideArticle({ g }: { g: NonNullable<Awaited<ReturnType<typeof loadGuide>>> }) {
  const gift = g.kind === "GIFT";
  const [{ baseUrl, site, compliance }, trail, publisher, routes] = await Promise.all([getSiteConfig(), categoryTrail(g.categoryId), publisherRef(), getLinkRoutes()]);
  const intro = g.seo?.metaDescription || g.intro?.replace(/[#*_>`[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  const items = await Promise.all(g.items.map(async (it) => ({
    ...it,
    card: await toCard(it.product),
    link: it.product.affiliateLinks.find(isAmazonLink) ?? null,
    otherLinks: [isFlipkartLink, ...(showsMyntra(routes) ? [isMyntraLink] : [])].flatMap((is) => it.product.affiliateLinks.find(is) ?? []).map((l) => ({
      ...l,
      label: STORE_LABEL[storeOfMarketplace(l.marketplace)],
      store: l.marketplace.toLowerCase() as StoreKey,
    })),
  })));
  const sells = (store: StoreKey) => items.some((i) => i.otherLinks.some((l) => l.store === store));
  const faqs = ((g.faqs as Faq[] | null) ?? []).filter((f) => f.question && f.answer);
  const url = `${baseUrl}${guidePath(g)}`;
  const budget = budgetOf(g.title);

  return (
    <article lang={g.language === "hi" ? "hi" : "en"} className="mx-auto max-w-4xl px-4 py-6">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: g.title,
            url,
            datePublished: g.publishedAt?.toISOString(),
            dateModified: g.updatedAt.toISOString(),
            ...(g.heroImage ? { image: [g.heroImage] } : {}),
            author: publisher,
            publisher,
            ...(intro ? { description: intro } : {}),
            inLanguage: g.language === "hi" ? "hi-IN" : "en-IN",
            mainEntityOfPage: url,
          },
          {
            "@context": "https://schema.org",
            "@type": "ItemList",
            itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, url: `${baseUrl}/product/${it.card.slug}`, name: it.card.title })),
          },
          ...(faqs.length >= 2
            ? [
                {
                  "@context": "https://schema.org",
                  "@type": "FAQPage",
                  mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
                },
              ]
            : []),
        ]}
      />
      <Breadcrumbs
        baseUrl={baseUrl}
        items={[
          gift ? { name: "Gift ideas", href: "/gifts" } : { name: "Buying guides", href: "/guides" },
          ...trail.slice(-1).map((t) => ({ name: t.name, href: `/category/${t.slug}` })),
          { name: g.title },
        ]}
      />
      <header className="mb-6 space-y-3">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight md:text-4xl">{g.title}</h1>
        <p className="text-sm text-muted-foreground">
          Updated {formatDate(g.updatedAt)} · {site.name} editorial team
        </p>
        <InlineDisclosure text={[compliance.associateStatement, compliance.disclosureText, sells("flipkart") ? compliance.flipkartStatement : "", sells("myntra") ? compliance.myntraStatement : ""].filter(Boolean).join(" ")} />
        {budget ? (
          <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            Prices change often, so a product here can cost more than {formatBudget(budget)} today. Check the current price in the store before you buy.
          </p>
        ) : null}
      </header>
      {g.heroImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={g.heroImage} alt="" className="mb-6 w-full rounded-xl object-cover" />
      ) : null}
      <Markdown>{g.intro}</Markdown>

      {items.length ? (
        <nav aria-label={gift ? "Gift ideas on this page" : "Products in this guide"} className="my-8 rounded-xl border bg-muted/30 p-5">
          <div className="mb-3 font-semibold">{gift ? "Gift ideas on this page" : "Products in this guide"}</div>
          <ol className="space-y-2 text-sm">
            {items.map((it, i) => (
              <li key={it.productId} className="flex gap-2">
                <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                <span>
                  <a href={`#p-${it.card.slug}`} className="font-medium hover:underline">
                    {it.card.title}
                  </a>
                  {it.label ? <span className="text-muted-foreground"> — {it.label}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}

      {g.howToChoose ? (
        <section aria-labelledby="how-h" className="my-8">
          <h2 id="how-h" className="mb-2 text-xl font-semibold tracking-tight">
            {gift ? "Gift tips" : "How to choose"}
          </h2>
          <Markdown>{g.howToChoose}</Markdown>
        </section>
      ) : null}

      <section aria-label="Products" className="my-8 space-y-4">
        {items.map((it, i) => (
          <div key={it.productId} id={`p-${it.card.slug}`} className="grid scroll-mt-24 gap-4 rounded-xl border p-4 sm:grid-cols-[140px_1fr]">
            <Link href={`/product/${it.card.slug}`} className="flex aspect-square items-center justify-center rounded-lg bg-white p-2">
              {it.card.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.card.image.url} alt={it.card.image.alt} loading="lazy" className="max-h-full max-w-full object-contain" />
              ) : (
                <ImageOff className="size-8 text-muted-foreground/40" />
              )}
            </Link>
            <div className="space-y-2">
              {it.label ? <div className="text-xs font-semibold tracking-wide text-primary uppercase">{it.label}</div> : null}
              <h3 className="text-lg font-semibold">
                <span className="text-muted-foreground">{i + 1}. </span>
                <Link href={`/product/${it.card.slug}`} className="hover:underline">
                  {it.card.title}
                </Link>
              </h3>
              {it.summary ? <p className="text-sm text-foreground/90">{it.summary}</p> : null}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {it.link ? <BuyButton linkId={it.link.id} appUrl={appLinkUrl(it.link, routes)} placement={gift ? "gift" : "guide"} size="sm" /> : null}
                {it.otherLinks.map((l) => (
                  <BuyButton key={l.id} linkId={l.id} appUrl={appLinkUrl(l, routes)} placement={`${gift ? "gift" : "guide"}-${l.store}`} storeLabel={l.label} store={l.store} size="sm" />
                ))}
                <Link href={`/product/${it.card.slug}`} className="text-sm text-primary hover:underline">
                  Full details
                </Link>
              </div>
            </div>
          </div>
        ))}
      </section>

      <Markdown>{g.body}</Markdown>

      {faqs.length ? (
        <section aria-labelledby="faq-h" className="my-8">
          <h2 id="faq-h" className="mb-3 text-xl font-semibold tracking-tight">
            Frequently asked questions
          </h2>
          <div className="divide-y rounded-xl border">
            {faqs.map((f) => (
              <details key={f.question} className="p-4">
                <summary className="cursor-pointer font-medium">{f.question}</summary>
                <p className="mt-2 text-sm leading-6">{f.answer}</p>
              </details>
            ))}
          </div>
        </section>
      ) : null}
      <p className="mt-8 text-xs text-muted-foreground">
        {gift ? "These gift ideas are" : "This guide is"} based on manufacturer and store product information, not hands-on testing. {compliance.independenceStatement}
      </p>
    </article>
  );
}
