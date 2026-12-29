// Small helpers with no dependencies, so any data module can use them without an import cycle.

/** Firestore rejects a write batch with more than this many operations. */
export const FIRESTORE_BATCH_LIMIT = 500;

/** Whether an untrusted value can name a single Firestore doc (a `/` would name a nested path). */
export function isDocId(value: unknown): value is string {
  return typeof value === "string" && value !== "" && !value.includes("/");
}
