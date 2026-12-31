import "server-only";
import { db } from "@/lib/db";
import { apiError } from "@/lib/api";
import { randomToken, sha256 } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import type { ApiKey } from "@prisma/client";

/** What a key may do besides reading. */
export const API_SCOPES = ["edit", "links", "import"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const API_KEY_RE = /^pk_[A-Za-z0-9_-]{43}$/;
export const REQUESTS_PER_MINUTE = 120;

export async function createApiKey(name: string, scopes: ApiScope[]) {
  const key = `pk_${randomToken(32)}`;
  const row = await db.apiKey.create({ data: { name, scopes, keyHash: sha256(key), hint: key.slice(-4) } });
  return { key, id: row.id };
}

/** The key from "Authorization: Bearer …", or "X-API-Key" for hosts that drop the Authorization header. */
export function keyFromHeaders(h: Headers): string | null {
  const bearer = h.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const key = bearer ?? h.get("x-api-key")?.trim() ?? "";
  return API_KEY_RE.test(key) ? key : null;
}

/**
 * Wraps an /api/v1 handler: needs a working key (with the scope, when one is given)
 * and keeps each key under the rate limit. There are no CORS headers on purpose:
 * a key used in browser code would be visible to every visitor.
 */
export function apiRoute<C>(handler: (req: Request, ctx: C, key: ApiKey) => Promise<Response>, scope?: ApiScope) {
  return async (req: Request, ctx: C): Promise<Response> => {
    const res = await run(req, ctx);
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  };

  async function run(req: Request, ctx: C): Promise<Response> {
    try {
      const raw = keyFromHeaders(req.headers);
      const key = raw ? await db.apiKey.findUnique({ where: { keyHash: sha256(raw) } }) : null;
      if (!key?.isActive) return apiError("Missing or invalid API key. Send it as: Authorization: Bearer <key>", 401);
      const limit = await rateLimit(`api:${key.id}`, REQUESTS_PER_MINUTE, 60);
      if (!limit.ok) {
        const res = apiError(`Too many requests: the limit is ${REQUESTS_PER_MINUTE} per minute.`, 429);
        res.headers.set("Retry-After", String(Math.max(1, Math.ceil((limit.resetAt.getTime() - Date.now()) / 1000))));
        return res;
      }
      if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
        await db.apiKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
      }
      if (scope && !key.scopes.includes(scope)) return apiError("This API key is read-only.", 403);
      return await handler(req, ctx, key);
    } catch (e) {
      console.error(`[api/v1] ${req.method} ${new URL(req.url).pathname}`, e);
      return apiError("Something went wrong on the server.", 500);
    }
  }
}
