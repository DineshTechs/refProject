import "server-only";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getSecret, getSettings } from "@/lib/settings";
import { rateLimit } from "@/lib/rate-limit";
import { getMarketplace, type Marketplace } from "@/lib/amazon/marketplaces";
import type { CreatorsItem, GetItemsResult, Money, VariationsResult } from "@/lib/amazon/types";

/**
 * Amazon Creators API client (replacement for the deprecated PA-API 5.0).
 * Verified against Associates Central documentation, Dec 2026:
 *  - OAuth 2.0 client-credentials token from the Login with Amazon endpoint
 *    for the credential's region (India → EU: api.amazon.co.uk), scope
 *    "creatorsapi::default", tokens valid for 3600 s and cached/shared.
 *  - POST https://creatorsapi.amazon/catalog/v1/getItems with
 *    Authorization: Bearer <token> and x-marketplace: www.amazon.in.
 *  - Errors: { type, message, reason, retryAfterSeconds? }; 429 = ThrottleException.
 */

const API_BASE = "https://creatorsapi.amazon/catalog/v1";
const TOKEN_CACHE_KEY = "secret:cache.amazonToken";
const REQUEST_TIMEOUT_MS = 15_000;

export const DEFAULT_RESOURCES = [
  "itemInfo.title",
  "itemInfo.byLineInfo",
  "itemInfo.features",
  "itemInfo.classifications",
  "itemInfo.contentInfo",
  "itemInfo.manufactureInfo",
  "itemInfo.productInfo",
  "itemInfo.technicalInfo",
  "itemInfo.externalIds",
  "images.primary.large",
  "images.variants.large",
  "browseNodeInfo.browseNodes",
  "browseNodeInfo.browseNodes.ancestor",
  "offersV2.listings.price",
  "offersV2.listings.availability",
  "offersV2.listings.condition",
  "offersV2.listings.isBuyBoxWinner",
  "offersV2.listings.merchantInfo",
  "parentASIN",
];

export const OFFER_RESOURCES = [
  "offersV2.listings.price",
  "offersV2.listings.availability",
  "offersV2.listings.condition",
  "offersV2.listings.isBuyBoxWinner",
  "offersV2.listings.merchantInfo",
  "images.primary.large",
  "images.variants.large",
];

export class CreatorsApiError extends Error {
  constructor(
    message: string,
    public readonly kind:
      | "NOT_CONFIGURED"
      | "AUTH"
      | "ACCESS_DENIED"
      | "VALIDATION"
      | "THROTTLED"
      | "NOT_FOUND"
      | "SERVER"
      | "NETWORK",
    public readonly status?: number,
    public readonly reason?: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "CreatorsApiError";
  }
  get retryable() {
    return this.kind === "THROTTLED" || this.kind === "SERVER" || this.kind === "NETWORK";
  }
}

export type CreatorsConfig = {
  credentialId: string;
  credentialSecret: string;
  credentialVersion: string;
  partnerTag: string;
  marketplace: Marketplace;
  maxRequestsPerSecond: number;
  enabled: boolean;
};

export async function getCreatorsConfig(): Promise<CreatorsConfig> {
  const s = await getSettings("amazon");
  return {
    credentialId: s.credentialId,
    credentialSecret: await getSecret("amazon", "credentialSecret"),
    credentialVersion: s.credentialVersion,
    partnerTag: s.partnerTag,
    marketplace: getMarketplace(s.marketplace),
    maxRequestsPerSecond: s.maxRequestsPerSecond,
    enabled: s.enabled,
  };
}

export function missingConfig(cfg: CreatorsConfig): string[] {
  const missing: string[] = [];
  if (!cfg.enabled) missing.push("Amazon API is disabled in settings");
  if (!cfg.credentialId) missing.push("Credential ID");
  if (!cfg.credentialSecret) missing.push("Credential Secret");
  if (!cfg.partnerTag) missing.push("Partner (tracking) tag");
  return missing;
}

async function logRequest(entry: {
  operation: string;
  marketplace?: string;
  statusCode?: number;
  success: boolean;
  durationMs: number;
  errorType?: string;
  errorMessage?: string;
  meta?: Record<string, unknown>;
}) {
  try {
    await db.aPIRequestLog.create({
      data: {
        provider: "AMAZON_CREATORS",
        operation: entry.operation,
        marketplace: entry.marketplace,
        statusCode: entry.statusCode,
        success: entry.success,
        durationMs: entry.durationMs,
        errorType: entry.errorType,
        errorMessage: entry.errorMessage?.slice(0, 1000),
        meta: (entry.meta ?? undefined) as object | undefined,
      },
    });
  } catch (e) {
    console.error("[creators-api] failed to log request", e);
  }
}

// ---------------------------------------------------------------------------
// Token management (cached in memory and, encrypted, in the database so all
// server processes share one token as Amazon recommends).
// ---------------------------------------------------------------------------

let memToken: { token: string; expiresAt: number; credentialId: string } | null = null;

async function readCachedToken(credentialId: string) {
  if (memToken && memToken.credentialId === credentialId && memToken.expiresAt - Date.now() > 120_000) return memToken.token;
  const row = await db.websiteSettings.findUnique({ where: { key: TOKEN_CACHE_KEY } });
  if (row && typeof row.value === "string") {
    try {
      const parsed = JSON.parse(decryptSecret(row.value)) as { token: string; expiresAt: number; credentialId: string };
      if (parsed.credentialId === credentialId && parsed.expiresAt - Date.now() > 120_000) {
        memToken = parsed;
        return parsed.token;
      }
    } catch {
      /* ignore corrupt cache */
    }
  }
  return null;
}

export async function clearTokenCache() {
  memToken = null;
  await db.websiteSettings.deleteMany({ where: { key: TOKEN_CACHE_KEY } });
}

async function fetchToken(cfg: CreatorsConfig, force = false): Promise<string> {
  if (!force) {
    const cached = await readCachedToken(cfg.credentialId);
    if (cached) return cached;
  }
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(cfg.marketplace.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        grant_type: "client_credentials",
        client_id: cfg.credentialId,
        client_secret: cfg.credentialSecret,
        scope: "creatorsapi::default",
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    await logRequest({ operation: "token", success: false, durationMs: Date.now() - started, errorType: "NETWORK", errorMessage: (e as Error).message });
    throw new CreatorsApiError("Could not reach the Amazon token service.", "NETWORK");
  }
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  await logRequest({
    operation: "token",
    statusCode: res.status,
    success: res.ok && !!body.access_token,
    durationMs: Date.now() - started,
    errorType: body.error,
    errorMessage: body.error_description,
  });
  if (res.status === 429) {
    const retry = Number(res.headers.get("retry-after")) || 300;
    throw new CreatorsApiError("Amazon token service is throttling requests.", "THROTTLED", 429, body.error, retry);
  }
  if (!res.ok || !body.access_token) {
    throw new CreatorsApiError(
      `Amazon rejected the credentials (${body.error ?? res.status}${body.error_description ? `: ${body.error_description}` : ""}).`,
      "AUTH",
      res.status,
      body.error,
    );
  }
  const expiresAt = Date.now() + (body.expires_in ?? 3600) * 1000;
  memToken = { token: body.access_token, expiresAt, credentialId: cfg.credentialId };
  const enc = encryptSecret(JSON.stringify(memToken));
  await db.websiteSettings.upsert({
    where: { key: TOKEN_CACHE_KEY },
    create: { key: TOKEN_CACHE_KEY, value: enc, isSecret: true },
    update: { value: enc },
  });
  return body.access_token;
}

// ---------------------------------------------------------------------------
// Request with throttling, retries and logging
// ---------------------------------------------------------------------------

async function waitForSlot(tps: number) {
  // Spread calls evenly: allow ceil(tps) calls per wall-clock second across all processes.
  const perSecond = Math.max(1, Math.floor(tps));
  for (let i = 0; i < 30; i++) {
    const second = Math.floor(Date.now() / 1000);
    const r = await rateLimit(`amazon:tps:${second}`, perSecond, 2);
    if (r.ok) return;
    await new Promise((res) => setTimeout(res, 1000 - (Date.now() % 1000) + Math.random() * 50));
  }
  throw new CreatorsApiError("Local Amazon API rate limit queue is saturated.", "THROTTLED");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callApi<T>(operation: string, body: Record<string, unknown>, cfg: CreatorsConfig, maxAttempts = 3): Promise<T> {
  const missing = missingConfig(cfg);
  if (missing.length) throw new CreatorsApiError(`Amazon Creators API is not configured: ${missing.join(", ")}.`, "NOT_CONFIGURED");

  let tokenRefreshed = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await waitForSlot(cfg.maxRequestsPerSecond);
    const token = await fetchToken(cfg);
    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/${operation}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json",
          "x-marketplace": cfg.marketplace.apiMarketplace,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (e) {
      await logRequest({
        operation,
        marketplace: cfg.marketplace.code,
        success: false,
        durationMs: Date.now() - started,
        errorType: "NETWORK",
        errorMessage: (e as Error).message,
        meta: { attempt },
      });
      if (attempt < maxAttempts) {
        await sleep(2 ** attempt * 500);
        continue;
      }
      throw new CreatorsApiError("Network error contacting the Amazon Creators API.", "NETWORK");
    }

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const errType = json.type as string | undefined;
    const reason = json.reason as string | undefined;
    const message = (json.message as string | undefined) ?? res.statusText;
    await logRequest({
      operation,
      marketplace: cfg.marketplace.code,
      statusCode: res.status,
      success: res.ok,
      durationMs: Date.now() - started,
      errorType: res.ok ? undefined : (errType ?? String(res.status)),
      errorMessage: res.ok ? undefined : `${reason ? `${reason}: ` : ""}${message}`,
      meta: { attempt, itemCount: Array.isArray(body.itemIds) ? body.itemIds.length : undefined },
    });

    if (res.ok) return json as T;

    if (res.status === 401 && !tokenRefreshed) {
      tokenRefreshed = true;
      await clearTokenCache();
      await fetchToken(cfg, true);
      attempt--; // do not count the token refresh as an attempt
      continue;
    }
    if (res.status === 429) {
      const wait = Number(json.retryAfterSeconds) || Number(res.headers.get("retry-after")) || 2 ** attempt;
      if (attempt < maxAttempts && wait <= 30) {
        await sleep(wait * 1000);
        continue;
      }
      throw new CreatorsApiError("Amazon Creators API rate limit reached.", "THROTTLED", 429, reason, wait);
    }
    if (res.status >= 500) {
      if (attempt < maxAttempts) {
        await sleep(2 ** attempt * 500);
        continue;
      }
      throw new CreatorsApiError(`Amazon Creators API server error: ${message}`, "SERVER", res.status, reason);
    }
    if (res.status === 401) throw new CreatorsApiError(`Authentication failed: ${reason ?? message}`, "AUTH", 401, reason);
    if (res.status === 403) {
      throw new CreatorsApiError(
        reason === "AssociateNotEligible"
          ? "Your Associates account is not eligible for Creators API access (Amazon requires recent qualifying sales)."
          : `Access denied: ${reason ?? message}`,
        "ACCESS_DENIED",
        403,
        reason,
      );
    }
    if (res.status === 404) throw new CreatorsApiError(message, "NOT_FOUND", 404, reason);
    throw new CreatorsApiError(`Request rejected: ${reason ?? ""} ${message}`.trim(), "VALIDATION", res.status, reason);
  }
  throw new CreatorsApiError("Amazon Creators API request failed.", "SERVER");
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export async function getItems(
  asins: string[],
  opts: { resources?: string[]; language?: "en" | "hi"; config?: CreatorsConfig } = {},
): Promise<GetItemsResult> {
  if (asins.length === 0) return { items: [], errors: [] };
  if (asins.length > 10) throw new Error("getItems accepts at most 10 ASINs per request");
  const cfg = opts.config ?? (await getCreatorsConfig());
  const language = opts.language === "hi" ? cfg.marketplace.languages.hi : cfg.marketplace.languages.en;
  const json = await callApi<Record<string, unknown>>(
    "getItems",
    {
      itemIds: asins,
      itemIdType: "ASIN",
      partnerTag: cfg.partnerTag,
      marketplace: cfg.marketplace.apiMarketplace,
      resources: opts.resources ?? DEFAULT_RESOURCES,
      condition: "New",
      currencyOfPreference: cfg.marketplace.currency,
      ...(language ? { languagesOfPreference: [language] } : {}),
    },
    cfg,
  );
  // The docs show both "itemsResult" and "itemResults"; accept either.
  const container = (json.itemsResult ?? json.itemResults ?? json.ItemsResult) as { items?: CreatorsItem[] } | undefined;
  return {
    items: container?.items ?? [],
    errors: ((json.errors ?? json.Errors) as GetItemsResult["errors"]) ?? [],
  };
}

/**
 * GetVariations. The operation and parameters are documented; the URL path
 * follows the same pattern as getItems (/catalog/v1/getVariations).
 */
export async function getVariations(asin: string, opts: { page?: number; config?: CreatorsConfig } = {}): Promise<VariationsResult> {
  const cfg = opts.config ?? (await getCreatorsConfig());
  const json = await callApi<Record<string, unknown>>(
    "getVariations",
    {
      asin,
      partnerTag: cfg.partnerTag,
      marketplace: cfg.marketplace.apiMarketplace,
      variationPage: opts.page ?? 1,
      resources: [
        "itemInfo.title",
        "variationSummary.price.highestPrice",
        "variationSummary.price.lowestPrice",
        "variationSummary.variationDimension",
      ],
    },
    cfg,
  );
  type Raw = {
    items?: { asin: string; detailPageURL?: string; itemInfo?: { title?: { displayValue?: string; Value?: string } }; variationAttributes?: { name: string; value: string }[] }[];
    variationSummary?: Record<string, unknown>;
  };
  const r = (json.variationsResult ?? json.VariationsResult) as Raw | undefined;
  const sum = r?.variationSummary as Record<string, unknown> | undefined;
  const price = (sum?.price ?? sum?.Price) as { highestPrice?: unknown; lowestPrice?: unknown } | undefined;
  const dims = (sum?.variationDimensions ?? sum?.variationDimension ?? []) as { name?: string; displayName?: string; values?: string[]; Values?: string[] }[];
  return {
    items: (r?.items ?? []).map((i) => ({
      asin: i.asin,
      detailPageURL: i.detailPageURL,
      title: i.itemInfo?.title?.displayValue ?? i.itemInfo?.title?.Value,
      attributes: i.variationAttributes ?? [],
    })),
    summary: sum
      ? {
          pageCount: sum.pageCount as number | undefined,
          variationCount: sum.variationCount as number | undefined,
          lowestPrice: price?.lowestPrice as Money | undefined,
          highestPrice: price?.highestPrice as Money | undefined,
          dimensions: dims.map((d) => ({ name: d.name, displayName: d.displayName, values: d.values ?? d.Values ?? [] })),
        }
      : null,
  };
}

/** Validates credentials by obtaining a token and (optionally) looking up one ASIN. */
export async function validateCredentials(testAsin?: string) {
  const cfg = await getCreatorsConfig();
  const missing = missingConfig(cfg);
  if (missing.length) return { ok: false as const, message: `Missing: ${missing.join(", ")}` };
  try {
    await clearTokenCache();
    await fetchToken(cfg, true);
    if (testAsin) {
      const res = await getItems([testAsin], { resources: ["itemInfo.title"], config: cfg });
      if (res.items[0]?.itemInfo?.title?.displayValue) {
        return { ok: true as const, message: `Connected. Test item: ${res.items[0].itemInfo.title.displayValue}` };
      }
      return { ok: false as const, message: res.errors[0]?.message ?? "Token OK, but the test ASIN returned no data." };
    }
    return { ok: true as const, message: "Credentials accepted: access token obtained." };
  } catch (e) {
    return { ok: false as const, message: (e as Error).message };
  }
}

/** Usage figures from the request log (Amazon does not expose quota via the API). */
export async function apiUsage() {
  const dayAgo = new Date(Date.now() - 86400_000);
  const [last24h, errors24h, throttled24h, lastCall] = await Promise.all([
    db.aPIRequestLog.count({ where: { provider: "AMAZON_CREATORS", operation: { not: "token" }, createdAt: { gte: dayAgo } } }),
    db.aPIRequestLog.count({ where: { provider: "AMAZON_CREATORS", success: false, createdAt: { gte: dayAgo } } }),
    db.aPIRequestLog.count({ where: { provider: "AMAZON_CREATORS", statusCode: 429, createdAt: { gte: dayAgo } } }),
    db.aPIRequestLog.findFirst({ where: { provider: "AMAZON_CREATORS" }, orderBy: { createdAt: "desc" } }),
  ]);
  return { last24h, errors24h, throttled24h, lastCall };
}
