import { NextResponse, type NextRequest } from "next/server";
import { isAppPage } from "@/lib/appPages";
import { ADMIN_COOKIE, SESSION_COOKIE, readSession } from "@/lib/token";

// /api/cron checks its own secret (CRON_SECRET).
const PUBLIC_EXACT = ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/verify-email", "/invite", "/privacy", "/terms", "/api/cron"];
const PUBLIC_PREFIX = ["/api/auth/", "/api/webhooks/", "/api/health", "/api/email/unsubscribe"];
const UNSAFE = ["POST", "PUT", "PATCH", "DELETE"];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // CSRF: browsers send Origin on cross-site requests; reject mismatches for state-changing API calls.
  // (Unsubscribe is exempt: mail apps POST to it, and its link is signed.)
  if (UNSAFE.includes(req.method) && pathname.startsWith("/api/") && !pathname.startsWith("/api/webhooks/") && !pathname.startsWith("/api/email/unsubscribe")) {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (origin && host && new URL(origin).host !== host) {
      return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
    }
  }

  if (PUBLIC_EXACT.includes(pathname) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // Platform admin area: its own sign-in page and cookie, separate from customer accounts.
  const adminArea = pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/api/admin/");
  if (adminArea) {
    if (pathname === "/admin/login") return NextResponse.next();
    if (await readSession(req.cookies.get(ADMIN_COOKIE)?.value, "admin")) return NextResponse.next();
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  // Not one of the app's pages: a public file such as the sitemap, or an address that doesn't exist (404).
  if (!isAppPage(pathname)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  // Come back to this page after signing in (e.g. from a reminder email).
  if (req.method === "GET" && pathname !== "/dashboard") url.searchParams.set("next", pathname + req.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:png|svg|ico|jpg|webp)$).*)"],
};
