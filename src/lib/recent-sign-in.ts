/** How recently a user must have signed in to do something drastic, like deleting their account. */
export const RECENT_SIGN_IN_MAX_AGE_MS = 5 * 60 * 1000;

/** Whether a sign-in at `authTimeSeconds` (a token's `auth_time`) is recent enough at `nowMs`. */
export function isRecentSignIn(authTimeSeconds: number, nowMs: number): boolean {
  if (!Number.isFinite(authTimeSeconds)) return false;
  return nowMs - authTimeSeconds * 1000 <= RECENT_SIGN_IN_MAX_AGE_MS;
}
