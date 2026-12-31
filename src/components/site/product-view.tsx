import Link from "next/link";
import { BadgeCheck, BookOpen, CalendarClock, Check, ChevronRight, Flame, Lightbulb, Minus, Plus, Search, ShieldCheck, Sparkles, Star, ThumbsDown, ThumbsUp, Users } from "lucide-react";
import type { ProductView as View } from "@/lib/public/product";
import { Breadcrumbs } from "./breadcrumbs";
import { Gallery } from "./gallery";
import { Markdown } from "./markdown";
import { BuyButton, InlineDisclosure, PriceBlock, PriceComparison } from "./affiliate";
import { ProductGrid } from "./product-card";
import { JsonLd } from "./json-ld";
import { CompareToggle } from "./compare-tray";
import { guidePath } from "@/lib/content/guide-path";
import { formatDate } from "@/lib/format";
import { accentPalette } from "@/lib/color";
import { StickyBuyBar } from "./sticky-buy-bar";

/** Page section with an accent-colored eyebrow line. */
function Section({ id, title, eyebrow, children }: { id: string; title: string; eyebrow?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-28">
      {eyebrow ? <div className="mb-1 text-xs font-semibold tracking-widest text-[var(--pa-ink)] uppercase">{eyebrow}</div> : null}
      <h2 id={`${id}-h`} className="mb-4 flex items-center gap-3 text-2xl font-semibold tracking-tight">
        <span className="h-6 w-1.5 rounded-full bg-[var(--pa)]" aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  );
}

const card = "rounded-2xl border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.12)]";

export function ProductView({ v, baseUrl, siteName = "", preview = false }: { v: View; baseUrl: string; siteName?: string; preview?: boolean }) {
  const p = v.product;
  const url = `${baseUrl}/product/${p.slug}`;
  const groups = new Map<string, typeof v.specs>();
  for (const s of v.specs) {
    const g = s.group || "Specifications";
    groups.set(g, [...(groups.get(g) ?? []), s]);
  }
  const lang = p.language === "hi" ? "hi" : "en";

  // Offers only with a fresh store price that is shown on the page.
  const inStock = v.offer?.availabilityType === "IN_STOCK" || /in stock/i.test(v.offer?.availability ?? "");
  const pricedOffers = [
    ...(v.offer?.amount && v.offer.currency
      ? [{ price: Number(v.offer.amount), currency: v.offer.currency, seller: v.storeLabel, inStock }]
      : []),
    ...(v.priceComparison?.rows
      .filter((r) => r.store === "flipkart" && r.price?.amount != null)
      .map((r) => ({ price: r.price!.amount!, currency: "INR", seller: "Flipkart", inStock: r.inStock === true })) ?? []),
  ];
  const offerLd =
    pricedOffers.length > 1
      ? {
          "@type": "AggregateOffer",
          lowPrice: Math.min(...pricedOffers.map((o) => o.price)),
          highPrice: Math.max(...pricedOffers.map((o) => o.price)),
          priceCurrency: "INR",
          offerCount: pricedOffers.length,
          offers: pricedOffers.map((o) => ({
            "@type": "Offer",
            price: o.price,
            priceCurrency: o.currency,
            url,
            seller: { "@type": "Organization", name: o.seller },
            ...(o.inStock ? { availability: "https://schema.org/InStock" } : {}),
          })),
        }
      : pricedOffers.length === 1
        ? {
            "@type": "Offer",
            price: pricedOffers[0].price,
            priceCurrency: pricedOffers[0].currency,
            url,
            ...(pricedOffers[0].seller === "Flipkart" ? { seller: { "@type": "Organization", name: "Flipkart" } } : {}),
            ...(pricedOffers[0].inStock ? { availability: "https://schema.org/InStock" } : {}),
          }
        : null;

  // Product structured data: only verified fields; offers only with a fresh price.
  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    name: p.title,
    url,
    ...(v.images.length ? { image: v.images.slice(0, 5).map((i) => i.url) } : {}),
    ...(p.shortDescription ? { description: p.shortDescription } : {}),
    ...(p.brand ? { brand: { "@type": "Brand", name: p.brand } } : {}),
    ...(p.model ? { model: p.model } : {}),
    sku: p.asin,
    ...(v.trail.length ? { category: v.trail.map((c) => c.name).join(" > ") } : {}),
    // Verified specifications as machine-readable properties (what answer engines quote).
    ...(v.specs.length
      ? { additionalProperty: v.specs.slice(0, 30).map((s) => ({ "@type": "PropertyValue", name: s.name, value: s.value })) }
      : {}),
    // Editorial pros and cons shown on the page; no rating is invented.
    ...(p.pros.length || p.cons.length
      ? {
          review: {
            "@type": "Review",
            name: `${p.title}: pros and cons`,
            author: { "@type": "Organization", "@id": `${baseUrl}/#organization`, name: siteName },
            datePublished: (p.publishedAt ?? p.updatedAt).toISOString(),
            ...(p.pros.length
              ? { positiveNotes: { "@type": "ItemList", itemListElement: p.pros.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x })) } }
              : {}),
            ...(p.cons.length
              ? { negativeNotes: { "@type": "ItemList", itemListElement: p.cons.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x })) } }
              : {}),
          },
        }
      : {}),
    ...(offerLd ? { offers: offerLd } : {}),
  };

  const accent = accentPalette(p.accentColor);
  const accentVars = {
    "--pa": accent.base,
    "--pa-ink": accent.ink,
    "--pa-soft": accent.soft,
    "--pa-tint": accent.tint,
    "--pa-border": accent.border,
  } as React.CSSProperties;

  // Up to four short specs as "at a glance" tiles in the hero.
  const glance = v.specs.filter((s) => s.value.length <= 28 && s.name.length <= 24).slice(0, 4);
  const flags = [
    p.isRecommended ? { icon: BadgeCheck, label: "Editor's pick" } : null,
    p.isTrending ? { icon: Flame, label: "Trending" } : null,
    p.isFeatured ? { icon: Star, label: "Featured" } : null,
  ].filter((x): x is { icon: typeof Star; label: string } => !!x);
  const hasProsCons = !!(p.pros.length || p.cons.length || v.checks.length);
  const sections = [
    v.specs.length ? ["specs", "Specifications"] : null,
    p.overview ? ["overview", "Overview"] : null,
    p.benefits.length || p.useCases.length ? ["benefits", "Who it's for"] : null,
    hasProsCons ? ["pros-cons", p.cons.length ? "Pros & cons" : "Our take"] : null,
    v.faqs.length ? ["faq", "FAQ"] : null,
  ].filter((x): x is string[] => !!x);
  const storeNames = [...(v.link ? ["Amazon"] : []), ...v.otherOffers.map((o) => o.label)];
  const hasBuy = !!(v.link || v.otherOffers.length);

  return (
    <article lang={lang} style={accentVars} className="pb-24 lg:pb-12">
      {!preview ? <JsonLd data={productLd} /> : null}
      {!preview && v.faqs.length >= 2 ? (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: v.faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
          }}
        />
      ) : null}

      {/* HERO: soft band tinted with the product's own color */}
      <div className="relative overflow-hidden border-b border-[var(--pa-border)]/60 bg-[linear-gradient(180deg,var(--pa-soft),#ffffff_85%)]">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-40 left-[10%] size-[36rem] rounded-full bg-[radial-gradient(closest-side,var(--pa-tint),transparent)] opacity-80 blur-2xl"
        />
        <div className="relative mx-auto max-w-7xl px-4 pt-5 pb-10">
          <Breadcrumbs
            baseUrl={baseUrl}
            items={[...v.trail.map((c) => ({ name: c.name, href: `/category/${c.slug}` })), { name: p.title }]}
          />

          <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-12">
            <div className="lg:sticky lg:top-24 lg:self-start">
              <div className="rounded-3xl bg-white/70 p-2 shadow-[0_24px_60px_-30px_var(--pa)] ring-1 ring-[var(--pa-border)]/50 backdrop-blur">
                <Gallery images={v.images.map((i) => ({ url: i.url, alt: i.alt }))} title={p.title} />
              </div>
            </div>

            <div className="space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {p.brand ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--pa-border)] bg-white/80 px-3 py-1 text-xs font-semibold tracking-wide text-[var(--pa-ink)] uppercase">
                      <span className="size-2 rounded-full bg-[var(--pa)]" aria-hidden />
                      {p.brand}
                    </span>
                  ) : null}
                  {flags.map((f) => (
                    <span key={f.label} className="inline-flex items-center gap-1 rounded-full bg-[var(--pa-tint)] px-2.5 py-1 text-xs font-medium text-[var(--pa-ink)]">
                      <f.icon className="size-3.5" aria-hidden /> {f.label}
                    </span>
                  ))}
                </div>
                <h1 className="text-3xl leading-[1.15] font-bold tracking-tight text-balance md:text-4xl">{p.title}</h1>
                {p.shortDescription ? <p className="text-lg leading-relaxed text-pretty text-muted-foreground">{p.shortDescription}</p> : null}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="size-3.5" aria-hidden /> Updated {formatDate(p.updatedAt)}
                  </span>
                  <Link href="/how-we-research" className="inline-flex items-center gap-1 hover:text-foreground">
                    <BookOpen className="size-3.5" aria-hidden /> How we research
                  </Link>
                </div>
              </div>

              {glance.length ? (
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {glance.map((s) => (
                    <div key={s.id} className="rounded-xl border border-[var(--pa-border)]/70 bg-white/80 p-3">
                      <dt className="truncate text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{s.name}</dt>
                      <dd className="mt-0.5 truncate text-sm font-semibold">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}

              {v.highlightsOrFeatures.length ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {v.highlightsOrFeatures.slice(0, 6).map((h) => (
                    <li key={h} className="flex gap-2.5 text-sm leading-snug">
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--pa-tint)] text-[var(--pa-ink)]">
                        <Check className="size-3.5" strokeWidth={3} aria-hidden />
                      </span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div id="buy-box" className={`${card} space-y-3 p-5`}>
                {v.priceComparison ? (
                  <>
                    <PriceComparison rows={v.priceComparison.rows} allPriced={v.priceComparison.allPriced} disclaimer={v.compliance.priceDisclaimer} placement="hero" />
                    <InlineDisclosure text={[v.link ? v.compliance.associateStatement : "", ...v.storeStatements, v.compliance.disclosureText].filter(Boolean).join(" ")} />
                  </>
                ) : (
                  <>
                    {v.offer ? <PriceBlock display={v.offer.display} at={v.offer.at} availability={v.offer.availability} disclaimer={v.compliance.priceDisclaimer} /> : null}
                    {v.link ? (
                      <>
                        <BuyButton linkId={v.link.id} appUrl={v.link.appUrl} placement="hero" storeLabel={v.storeLabel} className="w-full" />
                        <InlineDisclosure text={`${v.compliance.associateStatement} ${v.compliance.disclosureText}`} />
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">A purchase link is not available for this product right now.</p>
                    )}
                  </>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <CompareToggle id={p.id} title={p.title} />
                  {hasBuy ? (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden /> You buy on the store&apos;s own site
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky "on this page" navigation */}
      {sections.length > 1 ? (
        <nav aria-label="On this page" className="sticky top-16 z-30 border-b bg-background/85 backdrop-blur">
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2 text-sm">
            {sections.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className="shrink-0 rounded-full px-3 py-1.5 font-medium text-muted-foreground transition hover:bg-[var(--pa-soft)] hover:text-[var(--pa-ink)]"
              >
                {label}
              </a>
            ))}
          </div>
        </nav>
      ) : null}

      <div className="mx-auto mt-10 grid max-w-7xl gap-10 px-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-14">
          {v.specs.length ? (
            <Section id="specs" title="Key specifications" eyebrow="The details">
              <div className="grid gap-4 md:grid-cols-2">
                {[...groups.entries()].map(([g, rows]) => (
                  <div key={g} className={`${card} overflow-hidden ${groups.size === 1 ? "md:col-span-2" : ""}`}>
                    {groups.size > 1 ? <div className="border-b bg-[var(--pa-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--pa-ink)]">{g}</div> : null}
                    <table className="w-full text-sm">
                      <tbody>
                        {rows.map((s) => (
                          <tr key={s.id} className="border-t first:border-t-0 even:bg-muted/30">
                            <th scope="row" className="w-2/5 px-4 py-2.5 text-left align-top font-medium text-muted-foreground">
                              {s.name}
                            </th>
                            <td className="px-4 py-2.5 font-medium">{s.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Specifications from{" "}
                {p.dataSource === "CREATORS_API" ? "Amazon product data" : p.marketplace === "FLIPKART" ? "Flipkart product data" : p.marketplace === "MYNTRA" ? "Myntra product data" : "the manufacturer's published information"}. Check the
                listing before buying.
              </p>
            </Section>
          ) : null}

          {p.overview ? (
            <Section id="overview" title="Overview" eyebrow="What you should know">
              <div className="leading-relaxed">
                <Markdown>{p.overview}</Markdown>
              </div>
            </Section>
          ) : null}

          {p.benefits.length || p.useCases.length ? (
            <Section id="benefits" title="Who it's for" eyebrow="Benefits and best uses">
              <div className="grid gap-4 md:grid-cols-2">
                {p.benefits.length ? (
                  <div className={`${card} p-5`}>
                    <h3 className="mb-3 flex items-center gap-2 font-semibold">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-[var(--pa-tint)] text-[var(--pa-ink)]">
                        <Sparkles className="size-4" aria-hidden />
                      </span>
                      Benefits
                    </h3>
                    <ul className="space-y-2 text-sm">
                      {p.benefits.map((b) => (
                        <li key={b} className="flex gap-2">
                          <ChevronRight className="mt-0.5 size-4 shrink-0 text-[var(--pa-ink)]" aria-hidden /> {b}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {p.useCases.length ? (
                  <div className={`${card} p-5`}>
                    <h3 className="mb-3 flex items-center gap-2 font-semibold">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-[var(--pa-tint)] text-[var(--pa-ink)]">
                        <Users className="size-4" aria-hidden />
                      </span>
                      Best suited for
                    </h3>
                    <ul className="space-y-2 text-sm">
                      {p.useCases.map((b) => (
                        <li key={b} className="flex gap-2">
                          <ChevronRight className="mt-0.5 size-4 shrink-0 text-[var(--pa-ink)]" aria-hidden /> {b}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </Section>
          ) : null}

          {hasProsCons ? (
            <Section id="pros-cons" title={p.cons.length ? "Pros and cons" : "What to know"} eyebrow="Our honest take">
              <div className="grid gap-4 md:grid-cols-2">
                {p.pros.length ? (
                  <div className="rounded-2xl border border-emerald-200 bg-gradient-to-b from-emerald-50 to-white p-5">
                    <h3 className="mb-3 flex items-center gap-2 font-semibold text-emerald-800">
                      <ThumbsUp className="size-4" aria-hidden /> What we like
                    </h3>
                    <ul className="space-y-2 text-sm">
                      {p.pros.map((x) => (
                        <li key={x} className="flex gap-2">
                          <Plus className="mt-0.5 size-4 shrink-0 text-emerald-600" strokeWidth={3} aria-hidden /> {x}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {p.cons.length ? (
                  <div className="rounded-2xl border border-rose-200 bg-gradient-to-b from-rose-50 to-white p-5">
                    <h3 className="mb-3 flex items-center gap-2 font-semibold text-rose-800">
                      <ThumbsDown className="size-4" aria-hidden /> Worth knowing
                    </h3>
                    <ul className="space-y-2 text-sm">
                      {p.cons.map((x) => (
                        <li key={x} className="flex gap-2">
                          <Minus className="mt-0.5 size-4 shrink-0 text-rose-600" strokeWidth={3} aria-hidden /> {x}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {v.checks.length ? (
                  <div className="rounded-2xl border bg-muted/30 p-5 md:last:odd:col-span-2">
                    <h3 className="mb-3 flex items-center gap-2 font-semibold">
                      <Search className="size-4" aria-hidden /> Check before you buy
                    </h3>
                    <ul className="space-y-2 text-sm text-muted-foreground">
                      {v.checks.map((x) => (
                        <li key={x} className="flex gap-2">
                          <span aria-hidden>•</span> {x}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Editorial assessment based on the published specifications, not hands-on testing.</p>
            </Section>
          ) : null}

          {p.editorialNote ? (
            <aside className="relative overflow-hidden rounded-2xl border border-[var(--pa-border)] bg-[var(--pa-soft)] p-5 text-sm">
              <div className="mb-2 flex items-center gap-2 font-semibold text-[var(--pa-ink)]">
                <Lightbulb className="size-4" aria-hidden /> Editor&apos;s note (opinion)
              </div>
              <Markdown>{p.editorialNote}</Markdown>
            </aside>
          ) : null}

          {v.faqs.length ? (
            <Section id="faq" title="Frequently asked questions" eyebrow="Quick answers">
              <div className="space-y-3">
                {v.faqs.map((f) => (
                  <details key={f.question} className={`group ${card} px-5 py-4 open:ring-1 open:ring-[var(--pa-border)]`}>
                    <summary className="cursor-pointer list-none font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
                      <span className="flex items-center justify-between gap-4">
                        {f.question}
                        <span
                          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--pa-tint)] text-[var(--pa-ink)] transition group-open:rotate-45"
                          aria-hidden
                        >
                          <Plus className="size-4" />
                        </span>
                      </span>
                    </summary>
                    <p className="mt-3 text-sm leading-6 text-foreground/85">{f.answer}</p>
                  </details>
                ))}
              </div>
            </Section>
          ) : null}

          {hasBuy ? (
            <div
              id="final-cta"
              className="relative overflow-hidden rounded-3xl border border-[var(--pa-border)] bg-[linear-gradient(135deg,var(--pa-tint),var(--pa-soft)_55%,#ffffff)] p-6 md:p-8"
            >
              <div aria-hidden className="pointer-events-none absolute -right-16 -bottom-20 size-64 rounded-full bg-[var(--pa)] opacity-10 blur-2xl" />
              <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="text-xl font-semibold tracking-tight">
                    {storeNames.length > 1 ? `Compare the latest price on ${storeNames.slice(0, -1).join(", ")} and ${storeNames[storeNames.length - 1]}` : "Ready to check the latest price and availability?"}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">Prices and offers change often. The store page always has today&apos;s price.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {v.link ? <BuyButton linkId={v.link.id} appUrl={v.link.appUrl} placement="bottom" storeLabel={v.storeLabel} /> : null}
                  {v.otherOffers.map((o) => (
                    <BuyButton key={o.store} linkId={o.linkId} appUrl={o.appUrl} placement={`bottom-${o.store}`} storeLabel={o.label} store={o.store} />
                  ))}
                </div>
              </div>
              <div className="relative mt-4">
                <InlineDisclosure text={[v.link ? v.compliance.associateStatement : "", ...v.storeStatements].filter(Boolean).join(" ")} />
              </div>
            </div>
          ) : null}

          <p className="text-xs text-muted-foreground">
            Last updated {formatDate(p.updatedAt)}. {v.compliance.independenceStatement}{" "}
            <Link href="/how-we-research" className="underline underline-offset-2 hover:text-foreground">
              How we research products
            </Link>
            .
          </p>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-32 lg:self-start">
          {v.guides.length ? (
            <div className={`${card} p-5`}>
              <div className="mb-3 text-sm font-semibold">Related guides and gift ideas</div>
              <ul className="space-y-2.5 text-sm">
                {v.guides.map((g) => (
                  <li key={g.slug}>
                    <Link href={guidePath(g)} className="group flex items-start gap-2 hover:text-[var(--pa-ink)]">
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-[var(--pa-ink)] transition group-hover:translate-x-0.5" aria-hidden />
                      <span className="group-hover:underline">{g.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {v.comparisons.length ? (
            <div className={`${card} p-5`}>
              <div className="mb-3 text-sm font-semibold">Compare</div>
              <ul className="space-y-2.5 text-sm">
                {v.comparisons.map((c) => (
                  <li key={c.slug}>
                    <Link href={`/compare/${c.slug}`} className="group flex items-start gap-2 hover:text-[var(--pa-ink)]">
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-[var(--pa-ink)] transition group-hover:translate-x-0.5" aria-hidden />
                      <span className="group-hover:underline">{c.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {p.primaryCategory ? (
            <Link
              href={`/category/${p.primaryCategory.slug}`}
              className="flex items-center justify-between rounded-2xl border border-[var(--pa-border)] bg-[var(--pa-soft)] p-5 text-sm font-medium text-[var(--pa-ink)] transition hover:bg-[var(--pa-tint)]"
            >
              More in {p.primaryCategory.name}
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </aside>
      </div>

      {v.related.length ? (
        <section className="mx-auto mt-16 max-w-7xl px-4" aria-labelledby="related-h">
          <div className="mb-1 text-xs font-semibold tracking-widest text-[var(--pa-ink)] uppercase">Keep exploring</div>
          <h2 id="related-h" className="mb-5 text-2xl font-semibold tracking-tight">
            Related products
          </h2>
          <ProductGrid products={v.related} />
        </section>
      ) : null}

      {hasBuy && !preview ? (
        <StickyBuyBar watchId="buy-box" endId="final-cta" title={p.title} image={v.images[0]?.url} buttons={storeNames.length}>
          {v.link ? <BuyButton linkId={v.link.id} appUrl={v.link.appUrl} placement="sticky" storeLabel={v.otherOffers.length ? "Amazon" : v.storeLabel} size="sm" short={storeNames.length > 1} /> : null}
          {v.otherOffers.map((o) => (
            <BuyButton key={o.store} linkId={o.linkId} appUrl={o.appUrl} placement={`sticky-${o.store}`} storeLabel={o.label} store={o.store} size="sm" short={storeNames.length > 1} />
          ))}
        </StickyBuyBar>
      ) : null}
    </article>
  );
}
