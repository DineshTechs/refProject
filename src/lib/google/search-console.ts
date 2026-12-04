import "server-only";
import { createSign } from "node:crypto";
import { getSecret, getSettings } from "@/lib/settings";

/**
 * Read-only Google Search Console reporting (Search Analytics API) using a
 * service account. Scope: webmasters.readonly. This never submits URLs and
 * does not use the Indexing API.
 * Docs: https://developers.google.com/webmaster-tools/v1/searchanalytics/query
 */

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };
let tokenCache: { key: string; token: string; expires: number } | null = null;

export class SearchConsoleError extends Error {}

function parseKey(json: string): ServiceAccount {
  let sa: Partial<ServiceAccount>;
  try {
    sa = JSON.parse(json);
  } catch {
    throw new SearchConsoleError("The service account key is not valid JSON.");
  }
  if (!sa.client_email || !sa.private_key) throw new SearchConsoleError("The service account key needs client_email and private_key.");
  return sa as ServiceAccount;
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.key === sa.client_email && tokenCache.expires > now + 60) return tokenCache.token;
  // Only Google's own token endpoint is accepted, whatever the key file says.
  const aud = TOKEN_URL;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: sa.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 })}`;
  let signature: string;
  try {
    signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  } catch {
    throw new SearchConsoleError("Could not sign with the service account private key.");
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) throw new SearchConsoleError(`Google sign-in failed: ${data.error_description ?? res.status}`);
  tokenCache = { key: sa.client_email, token: data.access_token, expires: now + (data.expires_in ?? 3600) };
  return data.access_token;
}

export type GscRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
export type GscReport = { property: string; startDate: string; endDate: string; totals: Omit<GscRow, "key">; queries: GscRow[]; pages: GscRow[] };

export async function searchConsoleConfigured(): Promise<boolean> {
  const [g, key] = await Promise.all([getSettings("google"), getSecret("google", "serviceAccountJson")]);
  return !!(g.searchConsoleProperty && key);
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Clicks, impressions, CTR and position for the last `days` days (Search Console data lags 2–3 days). */
export async function searchConsoleReport(days = 28): Promise<GscReport> {
  const [g, keyJson] = await Promise.all([getSettings("google"), getSecret("google", "serviceAccountJson")]);
  const property = g.searchConsoleProperty.trim();
  if (!property || !keyJson) throw new SearchConsoleError("Set the Search Console property and service account key first.");
  const token = await accessToken(parseKey(keyJson));
  const end = new Date(Date.now() - 2 * 86400_000);
  const start = new Date(end.getTime() - (days - 1) * 86400_000);
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`;

  const query = async (dimensions: string[], rowLimit: number) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ startDate: ymd(start), endDate: ymd(end), dimensions, rowLimit, type: "web" }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      rows?: { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number }[];
      error?: { message?: string };
    };
    if (!res.ok) {
      const hint = res.status === 403 ? " Add the service account email as a user on the property in Search Console." : "";
      throw new SearchConsoleError(`Search Console: ${data.error?.message ?? res.status}.${hint}`);
    }
    return (data.rows ?? []).map((r) => ({ key: r.keys?.[0] ?? "", clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
  };

  const [total, queries, pages] = await Promise.all([query([], 1), query(["query"], 25), query(["page"], 25)]);
  const t = total[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  return { property, startDate: ymd(start), endDate: ymd(end), totals: { clicks: t.clicks, impressions: t.impressions, ctr: t.ctr, position: t.position }, queries, pages };
}
