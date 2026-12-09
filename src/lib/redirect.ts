const DEFAULT_AFTER_SIGN_IN = "/dashboard";

/** Matches `/dashboard` itself or anything beneath it (`/dashboard/…`, `/dashboard?…`). */
const SIGNED_IN_AREA = /^\/dashboard(?:[/?#]|$)/;

/**
 * Picks where to send a user after sign-in from an untrusted `next` query
 * value (set by the proxy when it bounces a signed-out visitor, e.g. one
 * opening a friend invite link). Only paths inside the signed-in area are
 * honored, so the value can't be used to redirect off-site; anything else
 * falls back to the dashboard.
 */
export function safeRedirectPath(next: string | null | undefined): string {
  if (!next || next.includes("\\") || !SIGNED_IN_AREA.test(next)) {
    return DEFAULT_AFTER_SIGN_IN;
  }
  return next;
}

/**
 * The sign-in page, keeping a non-default post-sign-in destination as `next`
 * so the visitor still lands where they were headed once they're in.
 */
export function signInPathFor(next: string | null | undefined): string {
  const safeNext = safeRedirectPath(next);
  return safeNext === DEFAULT_AFTER_SIGN_IN
    ? "/sign-in"
    : `/sign-in?next=${encodeURIComponent(safeNext)}`;
}
