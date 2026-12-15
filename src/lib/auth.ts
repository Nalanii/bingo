import { cache } from "react";
import { cookies } from "next/headers";
import { adminAuth } from "@/lib/firebase/admin";

export interface SessionUser {
  uid: string;
  email: string | null;
  /** When the user last actually signed in (the session claims' `auth_time`), in seconds since the epoch. */
  authTime: number;
}

export const SESSION_COOKIE_NAME = "session";

/**
 * Reads the session cookie and verifies it, optionally with Firebase's
 * revocation check (a network round trip to Firebase Auth). Shared by
 * `getUser` and `getUserCheckingRevocation`.
 */
async function readSessionUser(checkRevoked: boolean, caller: string): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!sessionCookie) return null;

  try {
    const claims = checkRevoked
      ? await adminAuth.verifySessionCookie(sessionCookie, true)
      : await adminAuth.verifySessionCookie(sessionCookie);
    return { uid: claims.uid, email: claims.email ?? null, authTime: claims.auth_time };
  } catch (error) {
    // Expired, revoked, or malformed cookie — or a misconfigured Admin SDK.
    // Log so credential/config issues are visible in server logs rather than
    // silently manifesting as "every user appears logged out."
    console.error(`${caller}: session cookie verification failed`, error);
    return null;
  }
}

/**
 * Returns the currently authenticated user from the session cookie, or null.
 * Use for page renders and read-only Server Actions.
 *
 * Verifies the signature and expiry locally against cached public keys, with
 * no network call, so every page render stays fast. (`src/proxy.ts` only
 * checks that the cookie exists, so this is the real check for page renders.) The trade-off: a revoked-but-unexpired session cookie can still
 * read pages until it expires. Anything that writes must use
 * `getUserCheckingRevocation` instead. Sign-out (`DELETE /api/auth/session`)
 * both clears the cookie and revokes the user's tokens. A write that runs
 * during a page render under `getUser` must guard itself against a deleted
 * account (as `ensureFriendCode` does).
 *
 * Wrapped in React's `cache()` so multiple calls within the same request
 * (e.g. a layout and the page it wraps) dedupe to a single verification.
 */
export const getUser = cache((): Promise<SessionUser | null> => readSessionUser(false, "getUser"));

/**
 * Like `getUser`, but also checks that the session hasn't been revoked, at the
 * cost of a round trip to Firebase Auth. Every Server Action that creates,
 * changes or deletes data (cards, completions, profile, friends, account
 * deletion) uses this, so a revoked session can't change anything.
 */
export const getUserCheckingRevocation = cache((): Promise<SessionUser | null> =>
  readSessionUser(true, "getUserCheckingRevocation"),
);
