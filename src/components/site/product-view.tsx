import Link from "next/link";
import { CheckCircle2, MinusCircle, PlusCircle } from "lucide-react";
import type { ProductView as View } from "@/lib/public/product";
import { Breadcrumbs } from "./breadcrumbs";
import { Gallery } from "./gallery";
import { Markdown } from "./markdown";
import { BuyButton, InlineDisclosure, PriceBlock } from "./affiliate";
import { ProductGrid } from "./product-card";
import { JsonLd } from "./json-ld";
import { CompareToggle } from "./compare-tray";
import { guidePath } from "@/lib/content/guide-path";
import { formatDate } from "@/lib/format";

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24">
      <h2 id={`${id}-h`} className="mb-3 text-xl font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function ProductView({ v, baseUrl, siteName = "", preview = false }: { v: View; baseUrl: string; siteName?: string; preview?: boolean }) {
  const p = v.product;
  const url = `${baseUrl}/product/${p.slug}`;
  const groups = new Map<string, typeof v.specs>();
  for (const s of v.specs) {
    const g = s.group || "Specifications";
    groups.set(g, [...(groups.get(g) ?? []), s]);
  }
  const lang = p.language === "hi" ? "hi" : "en";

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
    ...(v.offer?.amount && v.offer.currency
      ? {
          offers: {
            "@type": "Offer",
            price: v.offer.amount,
            priceCurrency: v.offer.currency,
            url,
            ...(v.offer.availabilityType === "IN_STOCK" || /in stock/i.test(v.offer.availability ?? "")
              ? { availability: "https://schema.org/InStock" }
              : {}),
          },
        }
      : {}),
  };

  return (
    <article lang={lang} className="mx-auto max-w-7xl px-4 py-6">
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
      <Breadcrumbs
        baseUrl={baseUrl}
        items={[...v.trail.map((c) => ({ name: c.name, href: `/category/${c.slug}` })), { name: p.title }]}
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Gallery images={v.images.map((i) => ({ url: i.url, alt: i.alt }))} title={p.title} />
        <div className="space-y-5">
          <div className="space-y-2">
            {p.brand ? <div className="text-sm font-medium text-primary">{p.brand}</div> : null}
            <h1 className="text-2xl leading-tight font-semibold tracking-tight md:text-3xl">{p.title}</h1>
            {p.shortDescription ? <p className="text-muted-foreground">{p.shortDescription}</p> : null}
          </div>

          {v.highlightsOrFeatures.length ? (
            <ul className="space-y-1.5">
              {v.highlightsOrFeatures.slice(0, 6).map((h) => (
                <li key={h} className="flex gap-2 text-sm">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--success)]" aria-hidden /> <span>{h}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
            {v.offer ? <PriceBlock display={v.offer.display} at={v.offer.at} availability={v.offer.availability} disclaimer={v.compliance.priceDisclaimer} /> : null}
            {v.link ? (
              <>
                <BuyButton linkId={v.link.id} placement="hero" storeLabel={v.storeLabel} className="w-full sm:w-auto" />
                <InlineDisclosure text={`${v.compliance.associateStatement} ${v.compliance.disclosureText}`} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">A purchase link is not available for this product right now.</p>
            )}
            <div className="pt-1">
              <CompareToggle id={p.id} title={p.title} />
            </div>
          </div>
          <nav aria-label="On this page" className="flex flex-wrap gap-2 text-sm">
            {[
              v.specs.length ? ["specs", "Specifications"] : null,
              p.overview ? ["overview", "Overview"] : null,
              p.pros.length || p.cons.length ? ["pros-cons", "Pros & cons"] : null,
              v.faqs.length ? ["faq", "FAQ"] : null,
            ]
              .filter((x): x is string[] => !!x)
              .map(([id, label]) => (
                <a key={id} href={`#${id}`} className="rounded-full border px-3 py-1 hover:bg-muted">
                  {label}
                </a>
              ))}
          </nav>
        </div>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-10">
          {v.specs.length ? (
            <Section id="specs" title="Key specifications">
              <div className="space-y-4">
                {[...groups.entries()].map(([g, rows]) => (
                  <div key={g} className="overflow-hidden rounded-xl border">
                    {groups.size > 1 ? <div className="bg-muted/50 px-4 py-2 text-sm font-medium">{g}</div> : null}
                    <table className="w-full text-sm">
                      <tbody>
                        {rows.map((s) => (
                          <tr key={s.id} className="border-t first:border-t-0">
                            <th scope="row" className="w-2/5 bg-muted/20 px-4 py-2 text-left font-medium text-muted-foreground">
                              {s.name}
                            </th>
                            <td className="px-4 py-2">{s.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
                <p className="text-xs text-muted-foreground">
                  Specifications from {p.dataSource === "CREATORS_API" ? "Amazon product data" : "the manufacturer's published information"}. Check the
                  listing before buying.
                </p>
              </div>
            </Section>
          ) : null}

          {p.overview ? (
            <Section id="overview" title="Overview">
              <Markdown>{p.overview}</Markdown>
            </Section>
          ) : null}

          {p.benefits.length || p.useCases.length ? (
            <div className="grid gap-6 md:grid-cols-2">
              {p.benefits.length ? (
                <Section id="benefits" title="Benefits">
                  <ul className="list-disc space-y-1.5 pl-5 text-sm">
                    {p.benefits.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </Section>
              ) : null}
              {p.useCases.length ? (
                <Section id="use-cases" title="Best suited for">
                  <ul className="list-disc space-y-1.5 pl-5 text-sm">
                    {p.useCases.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </Section>
              ) : null}
            </div>
          ) : null}

          {p.pros.length || p.cons.length ? (
            <Section id="pros-cons" title="Pros and cons">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border p-4">
                  <div className="mb-2 font-medium text-emerald-700">Pros</div>
                  <ul className="space-y-1.5 text-sm">
                    {p.pros.map((x) => (
                      <li key={x} className="flex gap-2">
                        <PlusCircle className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> {x}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border p-4">
                  <div className="mb-2 font-medium text-red-700">Cons</div>
                  <ul className="space-y-1.5 text-sm">
                    {p.cons.map((x) => (
                      <li key={x} className="flex gap-2">
                        <MinusCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden /> {x}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Editorial assessment based on the published specifications, not hands-on testing.</p>
            </Section>
          ) : null}

          {p.editorialNote ? (
            <aside className="rounded-xl border-l-4 border-primary bg-muted/30 p-4 text-sm">
              <div className="mb-1 font-medium">Editor&apos;s note (opinion)</div>
              <Markdown>{p.editorialNote}</Markdown>
            </aside>
          ) : null}

          {v.faqs.length ? (
            <Section id="faq" title="Frequently asked questions">
              <div className="divide-y rounded-xl border">
                {v.faqs.map((f) => (
                  <details key={f.question} className="group p-4">
                    <summary className="cursor-pointer list-none font-medium marker:hidden">
                      <span className="flex items-center justify-between gap-4">
                        {f.question}
                        <span className="text-muted-foreground transition group-open:rotate-45" aria-hidden>
                          +
                        </span>
                      </span>
                    </summary>
                    <p className="mt-2 text-sm leading-6 text-foreground/90">{f.answer}</p>
                  </details>
                ))}
              </div>
            </Section>
          ) : null}

          {v.link ? (
            <div className="flex flex-col items-start gap-2 rounded-xl border p-5">
              <div className="font-medium">Ready to check the latest price and availability?</div>
              <BuyButton linkId={v.link.id} placement="bottom" storeLabel={v.storeLabel} />
              <InlineDisclosure text={v.compliance.associateStatement} />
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

        <aside className="space-y-6">
          {v.guides.length ? (
            <div className="rounded-xl border p-4">
              <div className="mb-2 font-medium">Related guides and gift ideas</div>
              <ul className="space-y-2 text-sm">
                {v.guides.map((g) => (
                  <li key={g.slug}>
                    <Link href={guidePath(g)} className="text-primary hover:underline">
                      {g.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {v.comparisons.length ? (
            <div className="rounded-xl border p-4">
              <div className="mb-2 font-medium">Compare</div>
              <ul className="space-y-2 text-sm">
                {v.comparisons.map((c) => (
                  <li key={c.slug}>
                    <Link href={`/compare/${c.slug}`} className="text-primary hover:underline">
                      {c.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {p.primaryCategory ? (
            <div className="rounded-xl border p-4 text-sm">
              More in{" "}
              <Link href={`/category/${p.primaryCategory.slug}`} className="text-primary hover:underline">
                {p.primaryCategory.name}
              </Link>
            </div>
          ) : null}
        </aside>
      </div>

      {v.related.length ? (
        <section className="mt-12" aria-labelledby="related-h">
          <h2 id="related-h" className="mb-4 text-xl font-semibold tracking-tight">
            Related products
          </h2>
          <ProductGrid products={v.related} />
        </section>
      ) : null}
    </article>
  );
}
