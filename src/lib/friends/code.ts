/**
 * Friend codes use an unambiguous alphabet — no 0/O, 1/I/L — so a code read
 * aloud or typed off a phone screen can't be mistyped into a different one.
 */
export const FRIEND_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const FRIEND_CODE_LENGTH = 8;

const VALID_CODE = new RegExp(`^[${FRIEND_CODE_ALPHABET}]{${FRIEND_CODE_LENGTH}}$`);

/**
 * Generates a random friend code. `pick` returns an index in `[0, max)`; the
 * server passes `node:crypto`'s `randomInt` so codes can't be predicted from
 * one another, and tests inject a deterministic one. (Taking it as a
 * parameter keeps this module free of Node imports, so client components can
 * share the formatting helpers below.)
 */
export function generateFriendCode(pick: (max: number) => number): string {
  let code = "";
  for (let i = 0; i < FRIEND_CODE_LENGTH; i++) {
    code += FRIEND_CODE_ALPHABET[pick(FRIEND_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Normalizes user-typed or URL input into a canonical friend code, or null
 * if it can't be one. Case, spaces, and dashes are forgiven (codes are shown
 * as `ABCD-EFGH`), so pasting the displayed form still works.
 */
export function normalizeFriendCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  return VALID_CODE.test(code) ? code : null;
}

/** Splits a code into two halves for display, e.g. `ABCD-EFGH`. */
export function formatFriendCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)}-${code.slice(half)}`;
}

/** The path an invite link points at for a given code. */
export function friendInvitePath(code: string): string {
  return `/dashboard/friends/add/${code}`;
}
