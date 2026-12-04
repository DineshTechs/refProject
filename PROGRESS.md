# Build progress

This file tracks the phased build so work can resume in a new session. Update it at the end of every phase.

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture: Next.js 16, TS, Tailwind 4, shadcn/ui, Prisma 7 + PostgreSQL, schema, auth | ✅ Done |
| 2 | Admin dashboard: layout, dashboard, products, categories, settings | ✅ Done |
| 3 | Amazon: URL validation, ASIN extraction, Creators API, config, manual fallback, import queue | ✅ Done |
| 4 | AI engine: provider config, product content, SEO metadata, FAQs, guides, validation | ✅ Done |
| 5 | Public site: home, product, category, comparison, guide pages, search | ✅ Done |
| 6 | SEO: metadata, JSON-LD, sitemaps, robots, canonical, internal links, validation | ✅ Done |
| 7 | Analytics & compliance: click tracking, dashboard, legal pages, disclosures | ✅ Done |
| 8 | Tests, production build, deployment docs | ✅ Done |

## Key decisions

- **Next.js 16.5** App Router. `proxy.ts` (formerly middleware) only checks the session cookie; real auth checks run in the admin layout, server actions and route handlers. Cache Components are disabled (`cacheComponents: false`): pages render per request from PostgreSQL.
- **Prisma 7.10** with the `prisma-client` generator (output `src/generated/prisma`), `prisma.config.ts`, and `@prisma/adapter-pg`.
- **Full-text search**: `Product.searchVector` (tsvector) maintained by a trigger (migration `..._search_vector`), GIN index, plus a pg_trgm index on title.
- **Auth**: DB-backed sessions (random token, SHA-256 hash stored), httpOnly SameSite=Lax cookie, Argon2id passwords, login rate limit + lockout, per-session CSRF token for JSON route handlers (server actions rely on Next's origin check).
- **Secrets**: API keys can be saved from admin settings; stored AES-256-GCM encrypted (`ENCRYPTION_KEY`), never sent to the browser (masked only). Env vars act as fallbacks.
- **Job queue**: PostgreSQL-backed (`ImportJob`, `AIContentJob`) with `FOR UPDATE SKIP LOCKED` claiming; runs in-process (`instrumentation.ts`) or as `npm run worker`.
- **Amazon Creators API** (verified 2026-12-04 from Associates Central docs): OAuth2 client-credentials token (India = EU endpoint `https://api.amazon.co.uk/auth/o2/token`, scope `creatorsapi::default`), `POST https://creatorsapi.amazon/catalog/v1/getItems`, headers `Authorization: Bearer`, `x-marketplace: www.amazon.in`. Offers cached ≤1 h, item info ≤24 h, images hotlinked (not stored), price shown with IST timestamp + disclaimer.
- **AI safety**: the model only receives verified facts; output passes `src/lib/ai/validate.ts` (removes sentences with unverified numeric specs, prices, testing/rating/urgency claims; keeps only allow-listed internal links; flags copying of Amazon bullets). Generated content is returned to the editor for review; imports apply it to drafts only.
- **Publishing rules**: products auto-publish only when `completeness = COMPLETE` and `publishBlockers()` is empty. Guides/comparisons need ≥2 published products (`src/lib/content/editorial.ts`).
- **Public rendering**: the `(site)` route group is `force-dynamic` so publish/unpublish and Amazon data expiry show immediately; the build needs no database.
- **Affiliate clicks**: `/go/<linkId>` 302s to the stored URL unchanged, logs the click with `after()`, skips bots and unpublished products. Analytics are cookieless (daily HMAC visitor hash); GA4 loads only after consent.
- **Amazon data display**: images, features and specs only while within the item cache window; price only when enabled and fetched within the offer window, with IST timestamp and disclaimer. Product cards never show prices.
- **Google**: sitemap index + robots; optional read-only Search Console report via service account (no Indexing API, no URL resubmission).
- **Email**: optional SMTP (nodemailer) only for owner notifications of contact-form messages.
- **Local dev DB**: no Docker/Postgres on this machine, so `npm run db:start` runs `embedded-postgres` on port 5433 (db `affiliate_dev`, data in `.data/pg`).

## Resume checklist

1. `npm install`
2. `npm run db:start` (separate terminal) — or point `DATABASE_URL` at any PostgreSQL 14+
3. `npx prisma migrate deploy && npm run db:seed`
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

## Open items for the owner

- Enter Amazon Creators API credentials + tracking id and an AI API key in the admin (nothing is imported from Amazon until then; manual-fact imports work without it).
- Review the seeded legal pages and set the Website URL before launch.
- `npm audit`: high-severity ReDoS advisory in `effect` via the Prisma CLI (dev/migration tool only). Do not `audit fix --force` (downgrades Prisma); upgrade Prisma when fixed.
