import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { adminAuth } from "@/lib/firebase/admin";
import { profileExists, upsertProfile } from "@/lib/firestore/profiles";

const SESSION_COOKIE_NAME = "session";
const SESSION_EXPIRES_IN_MS = 14 * 24 * 60 * 60 * 1000; // 2 weeks

/**
 * Exchanges a Firebase ID token for an HTTP-only session cookie, and upserts
 * the user's profile doc. Called by the client right after any sign-in (Google or email link).
 *
 * The profile doc is the Bingoal account. If there isn't one yet and the body
 * doesn't say `createAccount: true`, nothing is written and no cookie is set:
 * the route answers `{ needsAccount: true, email }` so the client can ask the
 * user to confirm before a new account is made.
 */
export async function POST(request: Request) {
  let idToken: string | undefined;
  let createAccount = false;
  try {
    const body = (await request.json()) as { idToken?: unknown; createAccount?: unknown };
    idToken = typeof body.idToken === "string" ? body.idToken : undefined;
    createAccount = body.createAccount === true;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!idToken) {
    return NextResponse.json({ error: "Missing idToken" }, { status: 400 });
  }

  let decoded;
  let sessionCookie;
  try {
    [decoded, sessionCookie] = await Promise.all([
      adminAuth.verifyIdToken(idToken),
      adminAuth.createSessionCookie(idToken, { expiresIn: SESSION_EXPIRES_IN_MS }),
    ]);
  } catch (error) {
    console.error("session route: failed to verify/exchange idToken", error);
    return NextResponse.json({ error: "Invalid or expired idToken" }, { status: 401 });
  }

  if (!createAccount && !(await profileExists(decoded.uid))) {
    return NextResponse.json({ needsAccount: true, email: decoded.email ?? null });
  }

  await upsertProfile({
    uid: decoded.uid,
    email: decoded.email ?? null,
    displayName: typeof decoded.name === "string" ? decoded.name : null,
    avatarUrl: decoded.picture ?? null,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, sessionCookie, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_EXPIRES_IN_MS / 1000,
  });

  return NextResponse.json({ ok: true });
}

/** Clears the session cookie and revokes the user's refresh tokens. */
export async function DELETE() {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (sessionCookie) {
    try {
      const claims = await adminAuth.verifySessionCookie(sessionCookie);
      await adminAuth.revokeRefreshTokens(claims.uid);
    } catch {
      // Already invalid/expired — nothing to revoke.
    }
  }

  cookieStore.delete(SESSION_COOKIE_NAME);
  return NextResponse.json({ ok: true });
}
