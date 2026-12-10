/**
 * Shared ordering for a square's completions. A completion sorts by its
 * `completedAt`, falling back to `loggedAt` when it has no date. Pure, so it
 * works on the server (Dates) and the client (ISO strings) alike.
 */
export type OrderableCompletion = {
  id: string;
  completedAt: Date | string | null;
  loggedAt?: Date | string | null;
};

function toMillis(value: Date | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const millis = new Date(value).getTime();
  return Number.isNaN(millis) ? null : millis;
}

/** Milliseconds used to order a completion; `0` when it has neither date. */
export function completionOrderTime(completion: OrderableCompletion): number {
  return toMillis(completion.completedAt) ?? toMillis(completion.loggedAt) ?? 0;
}

function compareIds(a: OrderableCompletion, b: OrderableCompletion): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Comparator for most recent first; ties break by ascending `id`. */
export function compareCompletionsNewestFirst(
  a: OrderableCompletion,
  b: OrderableCompletion,
): number {
  const diff = completionOrderTime(b) - completionOrderTime(a);
  return diff !== 0 ? diff : compareIds(a, b);
}

/** Comparator for oldest first; ties also break by ascending `id`. */
export function compareCompletionsOldestFirst(
  a: OrderableCompletion,
  b: OrderableCompletion,
): number {
  const diff = completionOrderTime(a) - completionOrderTime(b);
  return diff !== 0 ? diff : compareIds(a, b);
}

/** ISO string of the newest dated completion, or `undefined` if none is dated. */
export function latestCompletedAt(
  completions: readonly OrderableCompletion[],
): string | undefined {
  let latest: number | null = null;
  for (const completion of completions) {
    const millis = toMillis(completion.completedAt);
    if (millis !== null && (latest === null || millis > latest)) latest = millis;
  }
  return latest === null ? undefined : new Date(latest).toISOString();
}
