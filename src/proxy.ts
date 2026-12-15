import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends visitors without a session cookie from /dashboard to sign-in.
 *
 * This is only an optimistic check: it looks for the cookie but doesn't verify
 * it. Every dashboard page and Server Action verifies the session itself (via
 * `getUser`/`getUserCheckingRevocation` in `src/lib/auth.ts`) and redirects or
 * refuses when it's invalid, so this check only gives signed-out visitors a
 * faster redirect that remembers where they were going.
 *
 * Don't import the Firebase Admin SDK (or anything that loads it, such as
 * `@/lib/auth`) here. On Vercel the proxy runs as its own function, where
 * Turbopack's external `firebase-admin` module fails to load, and a proxy that
 * throws turns every route into a 500. `src/proxy.test.ts` guards this.
 */
export function proxy(request: NextRequest) {
  const isPrivate = request.nextUrl.pathname.startsWith("/dashboard");
  if (!isPrivate) return NextResponse.next();

  // Same name as SESSION_COOKIE_NAME in src/lib/auth.ts, which can't be
  // imported here (see above).
  const hasSessionCookie = Boolean(request.cookies.get("session")?.value);
  if (hasSessionCookie) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/";
  url.search = "";
  url.searchParams.set("signin", "1");
  // Brings the visitor back after sign-in (e.g. to a friend invite link);
  // the sign-in components honor it via safeRedirectPath. Left off for
  // plain /dashboard, which is where sign-in lands anyway.
  const returnTo = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  if (returnTo !== "/dashboard") url.searchParams.set("next", returnTo);
  return NextResponse.redirect(url);
}

export const config = {
  // Run on all paths except static assets and images.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
