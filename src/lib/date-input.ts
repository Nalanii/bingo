/**
 * Helpers for converting between `<input type="date">` values (`YYYY-MM-DD`,
 * local calendar) and ISO 8601 timestamps. Shared by the completion log form
 * and the completion history modal.
 */

/** Converts an ISO 8601 timestamp to a `YYYY-MM-DD` value using local calendar date components. */
export function isoToDateInputValue(completedAt: string): string {
  const date = new Date(completedAt);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Converts a `YYYY-MM-DD` date-input value to an ISO 8601 string at local midnight for that date. */
export function dateInputValueToIso(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toISOString();
}

/** True for a complete, real `YYYY-MM-DD` value — false for "" (a cleared input) or a partial/invalid one. */
export function isValidDateInputValue(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(value).getTime());
}

/** Today's local calendar date as a `YYYY-MM-DD` date-input value. */
export function todayDateInputValue(now: Date = new Date()): string {
  return isoToDateInputValue(now.toISOString());
}

/**
 * Converts a date-input value to the ISO timestamp to store as a completion's
 * `completedAt`. Today keeps the current time, so several entries logged on
 * the same day stay in the order they were logged; any other day uses local
 * midnight.
 */
export function dateInputValueToCompletedAt(value: string, now: Date = new Date()): string {
  return value === todayDateInputValue(now) ? now.toISOString() : dateInputValueToIso(value);
}
