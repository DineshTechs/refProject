# Product page SEO, AEO and GEO rules

The rules this site follows for product pages, guides and comparisons. Built from a
review with the seo-aeo-geo-ultimate skills (seo-page, seo-schema, seo-commerce,
seo-content, seo-images, seo-aeo, seo-geo, seo-technical). Follow them when you change
public pages or the content generators. No rule here promises a ranking, rich result
or AI citation.

## Where each rule lives in the code

| Rule | Code |
| --- | --- |
| Title and meta description fallbacks (word-boundary cut, 60 / 158 chars) | `src/app/(site)/product/[slug]/page.tsx`, `onProductPublished` in `src/lib/products/service.ts` |
| Product JSON-LD (verified specs, editorial pros/cons, fresh price only) | `src/components/site/product-view.tsx` |
| One publisher entity (`/#organization`, `/#website`) | `src/lib/seo/entities.ts`, home page |
| Category CollectionPage + ItemList | `src/app/(site)/category/[slug]/page.tsx` |
| llms.txt site guide | `src/app/llms.txt/route.ts`, `src/lib/seo/llms.ts` |
| Admin SEO score and advice | `src/lib/seo/score.ts` |
| Automatic SEO fixes (editor "Fix SEO automatically", SEO Manager "Fix SEO for all products") | `src/lib/seo/autofix.ts` |
| Product page accent color (tints only; buy buttons keep store colors) | `src/lib/color.ts`, `src/components/site/product-view.tsx` |

## Product page rules

1. **Title**: brand + model + product type, 30–60 characters. Never paste the full Amazon title.
2. **Meta description**: 120–158 characters, says who the product suits and one concrete spec. No hype, no prices (they go stale).
3. **Short description answers first**: the first sentence says what the product is and who it is for.
4. **FAQ answers**: start with a direct 1–2 sentence answer, then detail. Keep under ~80 words. Only questions a real shopper asks.
5. **Specs**: show only verified specs; they also go into `additionalProperty` in the JSON-LD. Aim for 5+.
6. **Pros and cons**: both lists, specific and honest. They are marked up as `Review.positiveNotes` / `negativeNotes` with the site as author. Never add a star rating we did not measure.
7. **Offers**: price in JSON-LD only while the Amazon price is fresh (same rule as the visible price).
8. **Images**: every image needs descriptive alt text (what it shows, not keywords).
9. **Internal links**: primary category (breadcrumbs), related products, the guides and comparisons that include the product, and the How We Research page.
10. **Trust**: affiliate disclosure near the buy button, "Last updated" date, and a link to how we research.
11. **Never**: copy Amazon's bullets, invent test results, claim hands-on testing, or mark up content that is not visible on the page.

## Guides and comparisons

- Article JSON-LD uses the shared publisher entity for author and publisher, with real published and updated dates.
- Comparisons list the compared products in `about`. The verdict should name who each product suits.

## AI crawlers

`robots.txt` allows all crawlers except `/admin`, `/api/`, `/go/` and `/search`. Keep it that way unless the owner decides otherwise: blocking AI crawlers removes the site from AI answers.
