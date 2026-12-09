import { safeRedirectPath } from "@/lib/redirect";

/** localStorage key holding the email a sign-in link was sent to. */
export const EMAIL_FOR_SIGN_IN_KEY = "bingoal.emailForSignIn";

/** Page the emailed link lands on to complete sign-in. */
export const EMAIL_LINK_FINISH_PATH = "/sign-in/finish";

const DEFAULT_NEXT = safeRedirectPath(null);

/**
 * Builds the continue URL embedded in the sign-in email. The post-sign-in
 * destination rides along as `next` only when it differs from the default.
 */
export function buildEmailLinkContinueUrl(
  origin: string,
  next: string | null | undefined,
): string {
  const url = `${origin}${EMAIL_LINK_FINISH_PATH}`;
  const safeNext = safeRedirectPath(next);
  return safeNext === DEFAULT_NEXT ? url : `${url}?next=${encodeURIComponent(safeNext)}`;
}

/**
 * Recovers the post-sign-in destination from the finish page URL. Firebase's
 * action handler may instead carry the original continue URL as `continueUrl`,
 * so fall back to the `next` param inside it.
 */
export function readNextFromFinishUrl(href: string): string {
  try {
    const params = new URL(href).searchParams;
    const direct = params.get("next");
    if (direct) return safeRedirectPath(direct);

    const continueUrl = params.get("continueUrl");
    if (continueUrl) {
      return safeRedirectPath(new URL(continueUrl).searchParams.get("next"));
    }
  } catch {
    // Malformed URL: fall through to the default.
  }
  return DEFAULT_NEXT;
}

/** Inline message shown when an entered email fails validation. */
export const INVALID_EMAIL_MESSAGE = "That doesn't look like an email address.";

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isPlausibleEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(input));
}
