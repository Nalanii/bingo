/** Longest display name a user may save (after trimming). */
export const MAX_DISPLAY_NAME_LENGTH = 40;

export type DisplayNameResult = { ok: true; value: string | null } | { ok: false; error: string };

/** Trims a display name; an empty result means "no name" (stored as null). */
export function normalizeDisplayName(raw: string): DisplayNameResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    return { ok: false, error: `Keep it to ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.` };
  }
  return { ok: true, value: trimmed };
}
