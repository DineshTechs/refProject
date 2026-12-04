# Build progress

This file tracks the phased build so work can resume in a new session. Update it at the end of every phase.

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture: Next.js 16, TS, Tailwind 4, shadcn/ui, Prisma 7 + PostgreSQL, schema, auth | ✅ Done |
| 2 | Admin dashboard: layout, dashboard, products, categories, settings | ✅ Done |
| 3 | Amazon: URL validation, ASIN extraction, Creators API, config, manual fallback, import queue | ✅ Done |
| 4 | AI engine: provider config, product content, SEO metadata, FAQs, guides, validation | ✅ Done |
| 5 | Public site: home, product, category, comparison, guide pages, search | ⬜ |
| 6 | SEO: metadata, JSON-LD, sitemaps, robots, canonical, internal links, validation | ⬜ |
| 7 | Analytics & compliance: click tracking, dashboard, legal pages, disclosures | ⬜ |
| 8 | Tests, production build, deployment docs | ⬜ |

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
- **Local dev DB**: no Docker/Postgres on this machine, so `npm run db:start` runs `embedded-postgres` on port 5433 (db `affiliate_dev`, data in `.data/pg`).

## Resume checklist

1. `npm install`
2. `npm run db:start` (separate terminal) — or point `DATABASE_URL` at any PostgreSQL 14+
3. `npx prisma migrate deploy && npm run db:seed`
4. `npm run dev` → http://localhost:3000/admin (dev admin credentials are in `.env`)

## Log

- 2026-12-04 — Phase 1 complete: scaffold, schema + migrations, seed (categories, homepage sections, menus, legal pages), login/logout, admin shell, dashboard with live counts. Verified login in browser.
- 2026-12-04 — Phases 2-4 complete: product editor + bulk actions, categories (nested, cycle-safe, slug redirects), website settings, Creators API client (token cache, TPS limiter, retries, request log), SSRF-safe URL resolver, import pipeline with 10 stages and Postgres queue, import screen + history, Amazon/AI settings with connection tests, product/guide/comparison AI generation, guides + comparisons admin. Verified in browser: manual-fallback import (no API keys), duplicate detection, settings tests. A test draft product with ASIN B0TESTDEV1 exists in the dev DB only; delete it before release.
