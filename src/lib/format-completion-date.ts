/** Text shown for a completion that has no date. */
export const NO_DATE_LABEL = "No date";

/** Formats an ISO 8601 timestamp as a local date with a full month name, e.g. "January 1, 2026". */
export function formatCompletionDate(completedAt: string): string {
  return new Date(completedAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Formats an ISO 8601 timestamp as a compact local date, e.g. "Jan 1, 2026" —
 * short enough to stay on one line inside a square's footer, where the full
 * month name wrapped and pushed the square taller than it is wide.
 */
export function formatShortCompletionDate(completedAt: string): string {
  return new Date(completedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
