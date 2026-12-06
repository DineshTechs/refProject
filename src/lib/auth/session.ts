import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { randomToken, sha256, safeEqual } from "@/lib/crypto";
import type { AdminRole } from "@prisma/client";

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const ROLLING_REFRESH_MS = 1000 * 60 * 60; // extend at most hourly

export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-admin_session" : "admin_session";

export type CurrentAdmin = {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  sessionId: string;
  csrfToken: string;
};

export async function createSession(adminId: string, meta: { ip: string | null; userAgent: string | null }) {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({
    data: {
      tokenHash: sha256(token),
      adminId,
      csrfToken,
      expiresAt,
      ipAddress: meta.ip,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/** Returns the signed-in admin for this request, or null. Cached per request. */
export const getCurrentAdmin = cache(async (): Promise<CurrentAdmin | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 128) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { admin: true },
  });
  if (!session || session.expiresAt < new Date() || !session.admin.isActive) return null;

  // Rolling expiry, written at most once an hour.
  const remaining = session.expiresAt.getTime() - Date.now();
  if (SESSION_TTL_MS - remaining > ROLLING_REFRESH_MS) {
    await db.session
      .update({ where: { id: session.id }, data: { expiresAt: new Date(Date.now() + SESSION_TTL_MS) } })
      .catch(() => undefined);
  }

  return {
    id: session.admin.id,
    email: session.admin.email,
    name: session.admin.name,
    role: session.admin.role,
    sessionId: session.id,
    csrfToken: session.csrfToken,
  };
});

/** Use in admin pages and server actions. Redirects to login when signed out. */
export async function requireAdmin(roles?: AdminRole[]): Promise<CurrentAdmin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");
  if (roles && !roles.includes(admin.role)) {
    throw new Error("You do not have permission to perform this action.");
  }
  return admin;
}

/** For route handlers: returns admin or null, and checks the CSRF header on mutations. */
export async function adminFromRequest(req: Request): Promise<CurrentAdmin | null> {
  const admin = await getCurrentAdmin();
  if (!admin) return null;
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const header = req.headers.get("x-csrf-token") ?? "";
    if (!safeEqual(header, admin.csrfToken)) return null;
  }
  return admin;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  }
  jar.delete(SESSION_COOKIE);
}

export async function purgeExpiredSessions() {
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}

/** Roles with full access to the admin. Editors can only import and edit products. */
export const STAFF_ROLES: AdminRole[] = ["OWNER", "ADMIN"];

/**
 * For admin pages editors may not open: sends them to the products list.
 * Server actions use requireAdmin(STAFF_ROLES), which refuses instead.
 */
export async function requireStaffPage(): Promise<CurrentAdmin> {
  const admin = await requireAdmin();
  if (!STAFF_ROLES.includes(admin.role)) redirect("/admin/products");
  return admin;
}
