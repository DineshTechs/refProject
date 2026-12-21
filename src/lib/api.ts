import "server-only";
import { NextResponse } from "next/server";
import { adminFromRequest, type CurrentAdmin } from "@/lib/auth/session";
import type { Permission } from "@/lib/auth/permissions";

export function json<T>(data: T, init?: number | ResponseInit) {
  return NextResponse.json(data, typeof init === "number" ? { status: init } : init);
}

export function apiError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Wraps an admin route handler: requires a session (and CSRF header for mutations), and the permission when one is given. */
export function adminRoute<C>(
  handler: (req: Request, ctx: C, admin: CurrentAdmin) => Promise<Response>,
  perm?: Permission,
) {
  return async (req: Request, ctx: C) => {
    const admin = await adminFromRequest(req);
    if (!admin) return apiError("Unauthorized", 401);
    if (perm && !admin.permissions.includes(perm)) return apiError("Forbidden", 403);
    try {
      return await handler(req, ctx, admin);
    } catch (e) {
      console.error(`[api] ${req.method} ${new URL(req.url).pathname}`, e);
      return apiError(e instanceof Error ? e.message : "Internal error", 500);
    }
  };
}

export async function readJson<T = unknown>(req: Request, maxBytes = 256_000): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("Request body too large");
  return (text ? JSON.parse(text) : {}) as T;
}
