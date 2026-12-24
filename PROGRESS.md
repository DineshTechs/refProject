# Build progress

This file tracks the phased build so work can resume in a new session. Update it at the end of every phase.

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture: Next.js 16, TS, Tailwind 4, shadcn/ui, Prisma + MongoDB (originally PostgreSQL), schema, auth | ✅ Done |
| 2 | Admin dashboard: layout, dashboard, products, categories, settings | ✅ Done |
| 3 | Amazon: URL validation, ASIN extraction, Creators API, config, manual fallback, import queue | ✅ Done |
| 4 | AI engine: provider config, product content, SEO metadata, FAQs, guides, validation | ✅ Done |
| 5 | Public site: home, product, category, comparison, guide pages, search | ✅ Done |
| 6 | SEO: metadata, JSON-LD, sitemaps, robots, canonical, internal links, validation | ✅ Done |
| 7 | Analytics & compliance: click tracking, dashboard, legal pages, disclosures | ✅ Done |
| 8 | Tests, production build, deployment docs | ✅ Done |

## Key decisions

- **Next.js 16.5** App Router. `proxy.ts` (formerly middleware) only checks the session cookie; real auth checks run in the admin layout, server actions and route handlers. Cache Components are disabled (`cacheComponents: false`): pages render per request from MongoDB.
- **Database: MongoDB (Atlas)** since 2026-12-04, switched from PostgreSQL at the owner's request. Prisma 7 has no MongoDB connector, so the app uses **Prisma 6.19** (`prisma-client-js`, imported from `@prisma/client`) with `prisma db push` (no migrations). Atlas is a replica set, so `$transaction` works; write conflicts (P2034) are retried where they can happen.
- **Explicit nulls** (`src/lib/prisma-client.ts`): on MongoDB an optional field that is left out is not stored, and `where: { x: null }` does not match it. A client extension writes `null` for every omitted optional scalar on create/createMany/upsert, including nested creates, so null filters behave like SQL.
- **Schema shape for MongoDB**: SEO metadata is split per owner (`ProductSeo`, `CategorySeo`, `GuideSeo`, `ComparisonSeo`, `PageSeo`) with a required unique FK, because MongoDB unique indexes treat nulls as equal. Join tables have a surrogate `id` plus `@@unique`; Product↔Tag and related categories use id arrays; self-relations use `NoAction`. Prices are `Float`.
- **Search**: case-insensitive word match on title, brand and source title plus exact ASIN, ranked in an aggregation pipeline (`src/lib/public/search.ts`). No typo tolerance. Analytics reports use `aggregateRaw` with IST time buckets.
- **Rate limits** use one atomic `findAndModify` with a pipeline update.
- **Auth**: DB-backed sessions (random token, SHA-256 hash stored), httpOnly SameSite=Lax cookie, Argon2id passwords, login rate limit + lockout, per-session CSRF token for JSON route handlers (server actions rely on Next's origin check).
- **Secrets**: API keys can be saved from admin settings; stored AES-256-GCM encrypted (`ENCRYPTION_KEY`), never sent to the browser (masked only). Env vars act as fallbacks.
- **Job queue**: MongoDB-backed (`ImportJob`, `AIContentJob`). Enqueue dedupes inside a transaction that first writes a lock document; a worker claims a job with a conditional `updateMany` (QUEUED → RUNNING) so only one wins. Runs in-process (`instrumentation.ts`) or as `npm run worker` (which loads `scripts/node-server-only.cjs` so `server-only` imports work outside Next).
- **Amazon Creators API** (verified 2026-12-04 from Associates Central docs): OAuth2 client-credentials token (India = EU endpoint `https://api.amazon.co.uk/auth/o2/token`, scope `creatorsapi::default`), `POST https://creatorsapi.amazon/catalog/v1/getItems`, headers `Authorization: Bearer`, `x-marketplace: www.amazon.in`. Offers cached ≤1 h, item info ≤24 h, images hotlinked (not stored), price shown with IST timestamp + disclaimer.
- **AI safety**: the model only receives verified facts; output passes `src/lib/ai/validate.ts` (removes sentences with unverified numeric specs, prices, testing/rating/urgency claims; keeps only allow-listed internal links; flags copying of Amazon bullets). Generated content is returned to the editor for review; imports apply it to drafts only.
- **Publishing rules**: products auto-publish only when `completeness = COMPLETE` and `publishBlockers()` is empty. Guides/comparisons need ≥2 published products (`src/lib/content/editorial.ts`).
- **Public rendering**: the `(site)` route group is `force-dynamic` so publish/unpublish and Amazon data expiry show immediately; the build needs no database.
- **Affiliate clicks**: `/go/<linkId>` 302s to the stored URL unchanged, logs the click with `after()`, skips bots and unpublished products. On phones buttons link straight to the store (`appLinkUrl()`) so its app can open, and log the click with `POST /go/<linkId>`. Analytics are cookieless (daily HMAC visitor hash); GA4 loads only after consent.
- **Amazon data display**: images, features and specs only while within the item cache window; price only when enabled and fetched within the offer window, with IST timestamp and disclaimer. Product cards never show prices.
- **Google**: sitemap index + robots; optional read-only Search Console report via service account (no Indexing API, no URL resubmission).
- **Email**: optional SMTP (nodemailer) only for owner notifications of contact-form messages.
- **Local dev DB**: the owner's MongoDB Atlas cluster, database `affiliate` (connection string only in the gitignored `.env`). `setup-and-run.bat` asks for the connection string on first run.

## Resume checklist

1. `npm install`
2. `DATABASE_URL` in `.env` must be a MongoDB connection string (Atlas Network Access must allow this IP)
3. `npm run db:push && npm run db:seed` (stop the dev server first on Windows, or `prisma generate` fails with EPERM)
4. `npm run dev` → http://localhost:3000/admin (dev admin credentials are in `.env`)
5. Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`

Docs: README.md, docs/ADMIN-SETUP.md, docs/DEPLOYMENT.md, docs/API.md, .env.example.

## Log

- 2026-12-04 — Phase 1 complete: scaffold, schema + migrations, seed (categories, homepage sections, menus, legal pages), login/logout, admin shell, dashboard with live counts. Verified login in browser.
- 2026-12-04 — Phases 2-4 complete: product editor + bulk actions, categories (nested, cycle-safe, slug redirects), website settings, Creators API client (token cache, TPS limiter, retries, request log), SSRF-safe URL resolver, import pipeline with 10 stages and Postgres queue, import screen + history, Amazon/AI settings with connection tests, product/guide/comparison AI generation, guides + comparisons admin. Verified in browser: manual-fallback import (no API keys), duplicate detection, settings tests. A test draft product with ASIN B0TESTDEV1 exists in the dev DB only; delete it before release.
- 2026-12-04 — Phase 5 complete: public site (home sections, product, category, guides, comparisons, blog, CMS pages, search with suggestions, compare tray, newsletter and contact), /go click redirect, page-view beacon, consent + GA4.
- 2026-12-04 — Phase 6 complete: metadata helper, JSON-LD, sitemap index + child sitemaps, robots, SEO Manager (score recalculation, redirects with loop check, site-search report, Search Console tab).
- 2026-12-04 — Phase 7 complete: analytics dashboard (IST buckets, CSV export), structural affiliate-link checker (hourly), Pages admin, inbox, subscriber export, unsubscribe.
- 2026-12-04 — Phase 8 complete: 41 unit tests (URL/ASIN parsing + SSRF, AI output validation, SEO/slug, tracking/crypto), ESLint and tsc clean, production build passes. Added SMTP notifications and Search Console reporting so their settings are functional. Docs written. Dev test data (B0TESTDEV1, its jobs, /old-earbuds redirect, test page views) deleted.
- 2026-12-04 — Switched the database to MongoDB Atlas: Prisma 6 + MongoDB schema, explicit-nulls extension, per-owner SEO models, aggregation-based search and analytics, atomic rate limit and job claiming, `setup-and-run.bat` asks for the connection string. Fixed `npm run worker` (crashed under the react-server condition). Verified on Atlas: seed, imports, queue dedupe, search, analytics, all public and admin routes.
- 2026-12-23 — AI Bulk Scraper (`/admin/ai-scraper`): finds up to 50 products by category, keyword or Amazon chart, then imports them through the normal queue with `manual.auto` set. Details come from the Amazon page, else web research (Claude or OpenAI search; not Gemini, whose grounding terms forbid collecting results), else the listing title. Then AI content and `applySeoFixes`. When Amazon blocks the server the admin copies the list page and pastes it; it is parsed in the browser. Only products read from their Amazon page can be published automatically.
- 2026-12-23 — Both scrapers work for Amazon and Flipkart. `src/lib/scraper/flipkart-page.ts` and `flipkart-list.ts` read Flipkart pages without relying on its CSS classes (JSON-LD, page data, row shapes); `stores.ts` lists what each store offers. Flipkart has no trend charts, so its trends are popularity/newest searches. With the Flipkart Affiliate API set up, the API comes first for details and is the fallback for search. Prices are still never scraped.
- 2026-12-23 — AI Bulk Scraper: "Audience interest" tab (needs the analytics permission). `src/lib/audience/` totals the last 60 days of `PageView`, `AffiliateClick` and `SearchQuery` (old activity fades, 14-day half-life; at most 3 per daily visitor per page), leaves out searches with contact details or links, and needs 30 actions before it suggests anything. The AI turns the signals into store searches; ideas that cite no real signal are dropped. Up to 5 searches share the wanted number of products. Page views, clicks and searches of signed-in team members are no longer recorded.
- 2026-12-23 — Automatic budget guides (`/admin/guides/auto`, needs guides + products): "Search latest" finds "best X under ₹Y" topics with the AI provider's web search. Each guide is an `AIContentJob` (`guide_auto`) that `src/lib/guides/auto.ts` takes through research, store list, AI pick, import queue and writing; the worker runs it. ASINs come only from real store links in the search results or in the articles found (`web-products.ts`, `source-pages.ts`), never from the AI's own answer. Budget fit comes from the recommending pages, the store's price filter and the prices printed on the list page, which are compared and thrown away (`list-prices.ts`). When the store blocks the server and fewer than 2 ASINs were found, the admin pastes the store page or product links. Generated guide text may name only the guide's own budget (`budgetMask`). Guide pages now also show Flipkart buttons.
- 2026-12-23 — Autopilot (`/admin/autopilot`, products permission): adds products on a schedule. Settings are the `autopilot` group; each run is an `AIContentJob` (`autopilot_run`) that `src/lib/autopilot/run.ts` takes through planning, store lists, web search when every store blocks the server, AI choice, and the normal import queue. The in-process worker starts due runs; a run missed while the app was asleep is made up for once. When nothing can be found without a store page, the run waits (PARTIAL) for a pasted one. The import rules on publishing are unchanged: only facts from the store page or an official API publish without a person. No run starts, searches or chooses while the site's estimated AI cost this month is over the page's limit.
- 2026-12-23 — Autopilot finishes the SEO of every product it adds, drafts included (`src/lib/seo/complete.ts`: safe fixes, then one AI round for thin or missing parts), and at the start of each run improves up to 5 products already on the site with a score below 70. At most 2 tries per product, counted by `autopilot_seo` AIContentJob rows created before each try (their `output` keeps the old texts); after that it is listed on the Autopilot page. Limits are in `src/lib/autopilot/repair.ts`.
- 2026-12-23 — Autopilot checks drafts, old and new, and publishes the ones that pass (`src/lib/autopilot/drafts.ts`, rules in `draft-rules.ts`). A draft needs a name, picture, affiliate link, category, complete texts, an SEO score of 70+ and an AI check that its texts match its known facts. Missing parts are filled first (`gaps.ts`: category from the existing ones, link from the site's affiliate ID, name, picture and details only from the store or API, details also from web research; nothing is invented). Limits: 10 existing drafts per run, 2 checks, 2 fills and 2 SEO tries per product. Products held by a person (`hold` in the `autopilot` settings), taken offline before, or in review are never published by it. Live products without a category get one in the repair step.
- 2026-12-24 — Autopilot has two parts with their own switch, schedule and runs: "New products" (`autopilot_run` jobs) and "Fix drafts" (`autopilot_drafts` jobs, which also fix live products with bad SEO). One run works at a time. Settings saved before the split are read by `splitAutopilot` in `settings.ts`. "Fix drafts" deletes drafts it could not fix 7 days (adjustable) after the last try, the last edit, or the switch-on, whichever is latest; the rules are `deletableAt` in `draft-rules.ts`. Never deleted: held, offline, in review, used in a guide or comparison, or failing because of a missing category, a missing affiliate link or an AI error. At most 20 per run. Each deletion leaves an `autopilot_deleted` job so the product is not added again by Autopilot.

## Open items for the owner

- Enter Amazon Creators API credentials + tracking id and an AI API key in the admin (nothing is imported from Amazon until then; manual-fact imports work without it).
- Review the seeded legal pages and set the Website URL before launch.
- `npm audit`: high-severity ReDoS advisory in `effect` via the Prisma CLI (CLI only). Do not `audit fix --force`; upgrade Prisma 6.x when fixed.
- Change the Atlas database user's password (it was shared in chat) and update `.env`.
- Dec 23: Leaving an admin page no longer hides running work. Buying Guides lists guides still being made with their progress; AI text from the guide editor is saved into an empty guide, or offered when the guide is opened; the AI Bulk Scraper, bulk import and quick add keep their current batch when you change page.
- Dec 23: "+ New guide" has "Find products and create the guide": the typed title (budget optional) starts the same background job as Auto-create guides, with a first step that asks AI for the store search words.
