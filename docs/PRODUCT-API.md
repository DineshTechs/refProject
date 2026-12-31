# Product API

Lets another website read the products on https://wiseguide.shop and edit them. Create a key in **Admin > Product API** (owner only).

- Base address: `https://wiseguide.shop/api/v1`
- Send the key with every request: `Authorization: Bearer pk_…`. If your host removes that header, use `X-API-Key: pk_…`.
- Call the API from your **server**, never from browser code: a key in a web page can be copied by any visitor. Browsers on other domains are blocked.
- Limit: 120 requests per minute per key. After that you get `429` with a `Retry-After` header (seconds).
- Everything is JSON. Errors look like `{ "error": "message" }`.

| Status | Meaning |
| --- | --- |
| 400 | Bad query parameter, or the body is not valid JSON |
| 401 | Key missing, wrong or turned off |
| 403 | The key may not do this (read-only, or not allowed to change store links) |
| 404 | No such product |
| 413 | Body over 250 KB |
| 422 | A field has a wrong name or value; the message says which |
| 429 | Too many requests |

## Read products

`GET /products`

| Parameter | Meaning |
| --- | --- |
| `page` | Page number, from 1 |
| `limit` | Products per page, up to 100 (default 20) |
| `status` | `published` (default), `draft`, `review`, `archived` or `all` |
| `q` | Text in the title or brand, or an exact product code (ASIN) |
| `category` | Category id or slug |
| `brand` | Exact brand name, any capitalization |
| `store` | `amazon`, `flipkart` or `myntra`: only products with a link to that store |
| `updatedSince` | Only products changed at or after this time, e.g. `2026-12-27T10:00:00Z` |
| `view` | `ids` returns only `id`, `slug`, `status` and `updatedAt`, up to 1000 per page |

The order is fixed, so an edit made while you read the pages does not move products between them.

```json
{ "data": [ { "id": "…", "title": "…" } ], "page": 1, "limit": 20, "total": 134, "totalPages": 7 }
```

`GET /products/{id or slug}` returns `{ "data": { … } }` for one product.

### Keeping a copy up to date

1. First import: read every page of `GET /products?limit=100`. Store each product under its `id`.
2. Then, for example every hour: `GET /products?status=all&updatedSince=<time your last sync started>`. Hide products whose `status` is no longer `PUBLISHED`.
3. Once a day: read `GET /products?view=ids&status=all` and remove products that are no longer listed. Deleted products do not appear in step 2.

### Product fields

Fields you can edit:

| Field | Type and limits |
| --- | --- |
| `title` | Text, 3 to 250 |
| `slug` | Last part of the page address: lowercase letters, numbers, hyphens. The old address of a published product redirects to the new one |
| `status` | `DRAFT`, `REVIEW`, `PUBLISHED` or `ARCHIVED` |
| `language` | `en` or `hi` |
| `brand`, `manufacturer`, `model` | Text up to 120, or `null` |
| `sourceTitle` | The store's own title, up to 500 |
| `shortDescription` | Text up to 600 |
| `overview` | Text (Markdown) up to 20,000 |
| `features` | List of up to 20 texts |
| `highlights`, `benefits`, `useCases` | Lists of up to 15 texts |
| `pros`, `cons` | Lists of up to 12 texts |
| `faqs` | Up to 15 of `{ "question", "answer" }` |
| `relatedSearchTerms`, `tags` | Lists of up to 20 texts |
| `editorialNote` | Text up to 1,000 |
| `accentColor` | `#rrggbb`, or `null` for the site default |
| `categoryId` | Main category id (from `GET /categories`), or `null` |
| `categoryIds` | All category ids, up to 10 |
| `isFeatured`, `isTrending`, `isRecommended` | `true` or `false` |
| `images` | Up to 20 of `{ "url", "alt", "isPrimary" }`, https only |
| `specifications` | Up to 80 of `{ "name", "value", "group", "verified" }`. Only specs with `verified: true` show on the product page |
| `seo` | `metaTitle`, `metaDescription`, `canonicalUrl`, `ogTitle`, `ogDescription`, `ogImage`, `focusKeyword`, `keywords`, `noindex` |
| `amazonLinks` | Up to 10 of `{ "url", "isPrimary" }`. Needs a key that may change store links |
| `flipkartUrl`, `myntraUrl` | Product link, or `null`. Needs a key that may change store links |

Read-only fields: `id`, `asin`, `store`, `url` (the page on this site), `category`, `categories`, `links`, `price`, `seoScore`, `completeness`, `missingFields`, `createdAt`, `updatedAt`, `publishedAt`.

`links` has one entry per store link: `store`, `url` (the store link), `buyUrl`, `status` and `price`. Use `buyUrl` for your buy buttons: it counts the click in this site's analytics and sends Flipkart and Myntra visitors through Cuelinks when that is set up.

`price` is `null` unless a current price from the store's official API is available. Show "Check price" in that case. Prices can't be edited.

## Edit a product

`PATCH /products/{id or slug}` with only the fields to change:

```bash
curl -X PATCH "https://wiseguide.shop/api/v1/products/PRODUCT_ID" \
  -H "Authorization: Bearer YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"New title","pros":["Light","Long battery life"],"seo":{"metaTitle":"New meta title"}}'
```

- Fields you leave out stay as they are. The same goes for each field inside `seo`.
- A list replaces the whole list. To add one image, send all images including the new one.
- Read-only fields are ignored. Unknown names are refused with `422`.
- The change is live on this site at once if the product is published.

The answer is the saved product: `{ "data": { … }, "warnings": [] }`. If you ask for `PUBLISHED` but something required is missing, the other changes are saved, `status` stays as it was, and `warnings` says what is missing.

Products can't be added or deleted through the API. To take one off the site, set `status` to `ARCHIVED`.

## Import a product by search

Needs a key made with **Can ask you to import new products**. The site searches the store for `keyword` and imports the best matches through the normal import pipeline: details, content, SEO, then your Publishing settings decide whether the product is saved as a draft or published. A key can ask for 20 imports a day.

```http
POST /api/v1/imports
Authorization: Bearer pk_...
Content-Type: application/json

{ "keyword": "dehumidifier for bedroom", "store": "amazon", "sort": "rated", "limit": 1, "reason": "Damp walls and mould in winter" }
```

| Field | Default | Notes |
|---|---|---|
| `keyword` | required | 2 to 100 characters |
| `store` | `amazon` | `amazon` or `flipkart` |
| `sort` | `rated` | `featured`, `best` or `rated` (Flipkart has no `rated`; `featured` is used) |
| `limit` | `1` | 1 to 3 products |
| `reason` | `""` | Saved in the audit log |

The answer is `202` with `{ "data": [ { "asin", "title", "result", "jobId?", "productId?", "productSlug?", "productStatus?", "error?" } ] }`. `result` is one of:
- `queued`: a new import job was started.
- `importing`: an import of this product was already running (`jobId` is that job).
- `existing`: the product is already on the site.
- `invalid`: the product could not be queued.

A `502` or `503` means the store could not be searched (for example because it blocks the server for a while).

```http
GET /api/v1/imports/{jobId}
```

This returns `{ "data": { "id", "status", "stage", "error", "warnings", "createdAt", "finishedAt", "product": { "id", "slug", "status" } | null } }`. `status` is `QUEUED`, `RUNNING`, `COMPLETED`, `PARTIAL`, `FAILED` or `CANCELLED`. Once `product` is set, read it with `GET /api/v1/products/{id}`.

## Categories

`GET /categories` returns every active category: `id`, `name`, `slug`, `parentId`, `description`, `imageUrl`.

## Example: Node.js

```js
const API = "https://wiseguide.shop/api/v1";
const headers = { Authorization: `Bearer ${process.env.WISEGUIDE_API_KEY}` };

async function allProducts() {
  const products = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const res = await fetch(`${API}/products?limit=100&page=${page}`, { headers });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    products.push(...body.data);
    pages = body.totalPages;
  }
  return products;
}
```

## Example: PHP

```php
$ch = curl_init("https://wiseguide.shop/api/v1/products?limit=100");
curl_setopt_array($ch, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => ["Authorization: Bearer " . getenv("WISEGUIDE_API_KEY")],
]);
$products = json_decode(curl_exec($ch), true)["data"];
```
