# HTTP API

Most admin work goes through Next.js server actions (forms in `/admin`). The endpoints below are route handlers. All responses are JSON unless noted. Errors are `{ "error": "message" }` with a matching HTTP status.

## Public endpoints

### `GET /go/:linkId?pl=<placement>`

Outbound affiliate redirect used by every buy button.

- Responds `302`. An Amazon URL is used **unchanged** (tracking tag kept); Flipkart and Myntra links go through Cuelinks when that is set up (`outboundUrl()` in `src/lib/affiliate/route.ts`). `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`.
- Records an `AffiliateClick` after the response (placement, source page, device, referrer, daily cookieless visitor hash). Bots, and clicks on products that are not published (admin previews), are redirected but not counted.
- `404` if the link does not exist or its stored URL is not an https Amazon.in, Flipkart or Myntra URL (or one of their short links), so the endpoint cannot be used as an open redirect.
- `pl` is a free-form placement label (for example `hero`, `sticky`, `comparison`), max 40 characters.

### `POST /go/:linkId?pl=<placement>`

Records the same click without redirecting (`204`). On phones the buy buttons link straight to the store, because iPhones only open an app from the tapped link itself and not after a redirect; the button sends this request on tap. The direct URL comes from `appLinkUrl()` (`src/lib/affiliate/app-link.ts`): Amazon as stored (short links become the product link with the same tag), Flipkart in its `dl.flipkart.com/dl/` app form. Links it cannot convert, and stores that go through Cuelinks, keep using `GET /go`.

### `GET /api/search/suggest?q=<text>`

Type-ahead suggestions for the search box (prefix and fuzzy match). Requires 2+ characters. Rate limit: 120 requests per minute per visitor.

```json
{ "items": [ { "type": "product", "title": "…", "href": "/product/…", "meta": "Brand" },
             { "type": "category", "title": "…", "href": "/category/…" },
             { "type": "guide", "title": "…", "href": "/guides/…" } ] }
```

### `POST /api/track/view`

First-party page view beacon (sent by the site with `navigator.sendBeacon`). Body: `{ "path": "/product/x", "referrer": "https://…" | null }`. Always `204`; ignores bots, `/admin` and `/api` paths. Rate limit: 120 per minute per visitor. No cookies are set.

### Feeds

- `GET /sitemap.xml`: sitemap index.
- `GET /sitemaps/pages.xml`, `categories.xml`, `guides.xml`, `comparisons.xml`, `products-1.xml` … (published, indexable URLs only).
- `GET /robots.txt`.

## Product API for other websites

`/api/v1/products` and `/api/v1/categories`, with a key from Admin > Product API. See [PRODUCT-API.md](PRODUCT-API.md).

## Admin endpoints

Authentication: the admin session cookie set by `/admin/login`. Every non-GET request must also send the session's CSRF token in the `x-csrf-token` header (the admin UI does this automatically). Unauthenticated or bad-token requests get `401`; insufficient role gets `403`.

### `POST /api/admin/import`

Queue a product import. Rate limit: 60 per minute per admin.

```json
{
  "input": "https://www.amazon.in/dp/B0XXXXXXXX | https://amzn.to/xxxx | B0XXXXXXXX",
  "mode": "DEFAULT | DRAFT | PUBLISH",
  "manual": { "title": "…", "brand": "…", "description": "…", "features": ["…"], "categoryId": "…", "imageUrl": "https://…", "imageAlt": "…" }
}
```

`manual` is optional: facts you enter yourself when the Creators API is unavailable. `DEFAULT` uses the Publishing setting.

Response `202`:

```json
{ "jobId": "…", "asin": "B0XXXXXXXX", "duplicateOf": null, "existingProductId": null }
```

If the ASIN already exists, `duplicateOf` / `existingProductId` are set and no new import runs. `422` for unsupported or unsafe URLs (non-Amazon.in hosts, failed short-link resolution).

### `GET /api/admin/import/:jobId`

Job status for polling:

```json
{ "id": "…", "status": "QUEUED | RUNNING | COMPLETED | PARTIAL | FAILED | CANCELLED",
  "asin": "…", "marketplace": "IN", "stages": [ … ], "currentStage": "…", "warnings": [ … ],
  "error": null, "attempts": 1, "publishMode": "DRAFT", "runAfter": "…",
  "product": { "id": "…", "title": "…", "slug": "…", "status": "DRAFT", "completeness": "PARTIAL", "missingFields": ["…"], "seoScore": 72 } }
```

`PARTIAL` means the product was saved but information is missing; it is never marked complete.

### `POST /api/admin/import/:jobId`

`{ "action": "retry" }` (failed, partial or cancelled jobs) or `{ "action": "cancel" }` (queued jobs). `409` when the job is in the wrong state.

### `POST /api/admin/products/:id/refresh`

Fetch fresh data for one product from the Creators API now. `200 { "message": "…" }`; `404` if Amazon no longer returns the item; `412` if the API is not configured; `502` for API errors.

### `POST /api/admin/products/:id/regenerate`

Generate AI content for review. Nothing is saved.

```json
{ "sections": "all" }
{ "sections": ["titles", "overview", "faqs", "seo"], "current": { "images": [ … ] } }
```

Response: `{ "ok": true, "values": { …editor fields… }, "warnings": ["Removed a sentence with an unverified spec: …"] }`. `422` if the AI provider fails or returns unusable output; `429` when the per-admin generation limit is reached. Each call is logged as an `AIContentJob` with token usage.

### `GET /api/admin/analytics/export`

CSV download. Query: `type=clicks|products|series`, plus either `days=7|30|90|365` or `from=YYYY-MM-DD&to=YYYY-MM-DD` (IST), and `g=day|week|month` for `series`. Cells are escaped against spreadsheet formula injection.

### `GET /api/admin/subscribers/export`

CSV of active newsletter subscribers: email, consent time (UTC) and unsubscribe link. Any admin role; the export is recorded in the audit log.
