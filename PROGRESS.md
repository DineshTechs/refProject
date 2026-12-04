# Build progress

This file tracks the phased build so work can resume in a new session. Update it at the end of every phase.

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture: Next.js 16, TS, Tailwind 4, shadcn/ui, Prisma 7 + PostgreSQL, schema, auth | ✅ Done |
| 2 | Admin dashboard: layout, dashboard, products, categories, settings | ⏳ In progress |
| 3 | Amazon: URL validation, ASIN extraction, Creators API, config, manual fallback, import queue | ⬜ |
| 4 | AI engine: provider config, product content, SEO metadata, FAQs, guides, validation | ⬜ |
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
- **Local dev DB**: no Docker/Postgres on this machine, so `npm run db:start` runs `embedded-postgres` on port 5433 (db `affiliate_dev`, data in `.data/pg`).

## Resume checklist

1. `npm install`
2. `npm run db:start` (separate terminal) — or point `DATABASE_URL` at any PostgreSQL 14+
3. `npx prisma migrate deploy && npm run db:seed`
4. `npm run dev` → http://localhost:3000/admin (dev admin credentials are in `.env`)

## Log

- 2026-12-04 — Phase 1 complete: scaffold, schema + migrations, seed (categories, homepage sections, menus, legal pages), login/logout, admin shell, dashboard with live counts. Verified login in browser.
