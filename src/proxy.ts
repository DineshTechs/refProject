import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-admin_session" : "admin_session";

/** Admin pages that work while signed out. */
const PUBLIC_ADMIN_PAGES = new Set(["/admin/login", "/admin/forgot-password", "/admin/reset-password"]);

/**
 * Lightweight edge guard. It only checks that a session cookie is present;
 * full session validation (database lookup, role checks, CSRF) happens in the
 * admin layout, server actions and route handlers.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/admin") && !PUBLIC_ADMIN_PAGES.has(pathname)) {
    if (!request.cookies.get(SESSION_COOKIE)?.value) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.search = pathname === "/admin" ? "" : `?next=${encodeURIComponent(pathname)}`;
      return NextResponse.redirect(url);
    }
  }

  // Tells the root layout to leave public-site tags (Google Tag Manager) out of admin pages.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-admin-area", "1");
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin") || pathname.startsWith("/telegram")) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    res.headers.set("Cache-Control", "no-store");
  }
  return res;
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*", "/telegram"],
};
