import { NextResponse, type NextRequest } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";

/** Gates everything under /dashboard behind a valid Firebase session cookie. */
export async function proxy(request: NextRequest) {
  const isPrivate = request.nextUrl.pathname.startsWith("/dashboard");
  if (!isPrivate) return NextResponse.next();

  const sessionCookie = request.cookies.get("session")?.value;
  let authenticated = false;

  if (sessionCookie) {
    try {
      await adminAuth.verifySessionCookie(sessionCookie);
      authenticated = true;
    } catch {
      authenticated = false;
    }
  }

  if (!authenticated) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    url.searchParams.set("signin", "1");
    // Brings the visitor back after sign-in (e.g. to a friend invite link);
    // GoogleSignInButton only honors it via safeRedirectPath. Left off for
    // plain /dashboard, which is where sign-in lands anyway.
    const returnTo = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    if (returnTo !== "/dashboard") url.searchParams.set("next", returnTo);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Run on all paths except static assets and images.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
