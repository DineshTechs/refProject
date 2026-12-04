# Amazon India Affiliate SEO Platform

A Next.js site and admin panel for publishing Amazon.in affiliate product pages. Paste an Amazon URL, short link, affiliate link or ASIN; the platform fetches product data from the official **Amazon Creators API**, has an AI model draft original content from those verified facts, scores the page for SEO, and saves it as a draft or published page.

> As an Amazon Associate I earn from qualifying purchases. This statement is shown in the site footer and next to every buy button.

## What it does

- **Importer**: accepts `amazon.in` URLs, `amzn.to` / `amzn.in` / `a.co` short links and bare ASINs. Short links are resolved with an SSRF-safe resolver that only follows redirects to supported Amazon hosts. Duplicates are detected. Product data comes only from the Creators API (no HTML scraping). Without API access you can import with manually entered facts; such products are marked incomplete and cannot auto-publish.
- **AI content** (OpenAI or any OpenAI-compatible API): titles, summary, overview, highlights, benefits, use cases, pros and cons, FAQs, image alt text, SEO metadata, categories and tags, in English or Hindi. The model only sees verified facts, and every output is filtered: sentences with prices, unverified numeric specs, fake testing, ratings or urgency claims are removed, and only known internal links are kept.
- **Public site**: home page, product, category, guide, comparison, blog and CMS pages, full-text search with suggestions, a compare tray, and newsletter and contact forms.
- **Amazon data rules**: prices appear only when enabled and fetched within the last hour, with an IST timestamp and Amazon's disclaimer; otherwise they are hidden. Amazon images, features and specs are hidden once they are older than the cache window. Ratings and reviews are never shown or generated.
- **Affiliate links**: buy buttons go through `/go/<id>`, which records the click (bots excluded) and sends a 302 to the stored Amazon URL unchanged, so the tracking tag is preserved. Links are `rel="sponsored nofollow"`.
- **SEO**: metadata, canonical URLs, Open Graph, JSON-LD (Product, BreadcrumbList, FAQPage, Article, ItemList, WebSite, Organization), sitemap index, robots.txt, a 0–100 page score with issues, and a redirect manager.
- **Analytics**: first-party, cookieless page views and outbound clicks by product, category, placement, device and source, with CSV export. GA4 is optional and loads only after cookie consent. Sales and commissions are not shown (Amazon reports those in Associates Central).
- **Admin**: dashboard, import and import history, products, categories, guides, comparisons, pages and blog, inbox and subscribers, SEO manager, analytics, and settings for the website, Amazon and AI. Roles: Owner, Admin, Editor.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui · PostgreSQL 14+ · Prisma 7 · Zod 4 · Vitest. Background jobs use a PostgreSQL-backed queue (no Redis).

## Quick start (local)

Requires Node.js 20.9+ (22 LTS recommended).

```powershell
npm install
Copy-Item .env.example .env      # then fill in SESSION_SECRET and ENCRYPTION_KEY (commands are in the file)
npm run db:start                 # in its own terminal: embedded PostgreSQL on port 5433
npx prisma migrate deploy
npm run db:seed                  # categories, menus, homepage sections, legal pages; first admin from ADMIN_EMAIL/ADMIN_PASSWORD
npm run dev
```

If you already have PostgreSQL, skip `db:start` and point `DATABASE_URL` at it.

Open http://localhost:3000/admin and sign in. To create or reset an admin:

```powershell
npm run admin:create -- --email you@example.com --name "Your Name" --role OWNER
```

Then follow [docs/ADMIN-SETUP.md](docs/ADMIN-SETUP.md) to connect Amazon and the AI provider.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run worker` | Standalone background worker (imports, Amazon refresh, link checks) |
| `npm run db:start` | Embedded PostgreSQL for local development |
| `npm run db:migrate` / `db:deploy` | Create a migration (dev) / apply migrations (prod) |
| `npm run db:seed` | Seed default content |
| `npm run admin:create` | Create or reset an admin account |
| `npm run lint` · `npm run typecheck` · `npm test` | Quality checks |

## Documentation

- [docs/ADMIN-SETUP.md](docs/ADMIN-SETUP.md): first admin, Amazon Creators API, AI provider, website, legal pages, Google Search Console and GA4.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production deployment, worker, backups, security checklist.
- [docs/API.md](docs/API.md): HTTP endpoints.
- [PROGRESS.md](PROGRESS.md): build log and key design decisions.
- [.env.example](.env.example): environment variables.

## Project layout

```
prisma/              schema, migrations, seed
scripts/             worker, admin creation, embedded dev database
src/app/(site)/      public site
src/app/admin/       admin panel (login + (panel) routes)
src/app/api/         route handlers (admin APIs, search suggestions, page views)
src/app/go/[id]/     affiliate click redirect
src/lib/amazon/      URL parsing, SSRF-safe resolver, Creators API client, sync, link checks
src/lib/ai/          provider client, prompts, content generators, output validation
src/lib/import/      import pipeline
src/lib/jobs/        PostgreSQL job queue and worker
src/lib/seo/         metadata, JSON-LD, scoring, sitemaps
src/lib/analytics/   tracking helpers and reports
tests/               unit tests
```

## Compliance notes

This software helps you follow the Amazon Associates Operating Agreement and Creators API terms, but you are responsible for your own compliance. The seeded legal pages are published with starter text: review and edit them for your business before launch. The platform does not guarantee indexing or rankings in Google.
