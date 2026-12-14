import { FieldValue, type QueryDocumentSnapshot, type Timestamp } from "firebase-admin/firestore";
import { unstable_cache } from "next/cache";
import { compareCompletionsNewestFirst } from "@/lib/completion-order";
import { db } from "@/lib/firebase/admin";

export interface Completion {
  id: string;
  squareId: string;
  /** `null` when the completion has no date. */
  completedAt: Date | null;
  /** When the completion was logged; absent on legacy docs. */
  loggedAt?: Date;
  note?: string;
  photoPath?: string;
}

function toCompletion(doc: QueryDocumentSnapshot): Completion {
  const data = doc.data() as {
    squareId: string;
    completedAt?: Timestamp;
    loggedAt?: Timestamp;
    note?: string;
    photoPath?: string;
  };
  return {
    id: doc.id,
    squareId: data.squareId,
    completedAt: data.completedAt ? data.completedAt.toDate() : null,
    ...(data.loggedAt ? { loggedAt: data.loggedAt.toDate() } : {}),
    ...(data.note !== undefined ? { note: data.note } : {}),
    ...(data.photoPath !== undefined ? { photoPath: data.photoPath } : {}),
  };
}

/**
 * Reads completion docs for a single square, sorted in memory (rather than
 * via `.orderBy`) so this doesn't need a composite Firestore index — a
 * square's completion count is small.
 */
export async function getSortedCompletionDocs(
  cardId: string,
  squareId: string,
): Promise<QueryDocumentSnapshot[]> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  const existing = await completions.where("squareId", "==", squareId).get();
  return existing.docs
    .map((doc) => ({ doc, completion: toCompletion(doc) }))
    .sort((a, b) => compareCompletionsNewestFirst(a.completion, b.completion))
    .map(({ doc }) => doc);
}

/** Reads all completion docs for a card. */
export async function getCompletions(cardId: string): Promise<Completion[]> {
  const snapshot = await db.collection("cards").doc(cardId).collection("completions").get();
  return snapshot.docs.map(toCompletion);
}

/** Cache tag for a card's per-square completion counts. */
export function completionCountsTag(cardId: string): string {
  return `completion-counts:${cardId}`;
}

/** Tallies a card's completions per square, reading only each doc's `squareId`. */
async function tallyCompletionsBySquare(cardId: string): Promise<Record<string, number>> {
  const snapshot = await db
    .collection("cards")
    .doc(cardId)
    .collection("completions")
    .select("squareId")
    .get();
  const counts: Record<string, number> = {};
  for (const doc of snapshot.docs) {
    const { squareId } = doc.data() as { squareId: string };
    counts[squareId] = (counts[squareId] ?? 0) + 1;
  }
  return counts;
}

/**
 * A card's completion count per square id. Cached across requests until a
 * completion is added or removed (see `invalidateCompletionCounts` in the
 * play actions). Performs no access check — callers authorize first.
 */
export function getCompletionCountsBySquare(cardId: string): Promise<Record<string, number>> {
  return unstable_cache(tallyCompletionsBySquare, ["completion-counts"], {
    tags: [completionCountsTag(cardId)],
  })(cardId);
}

/** Counts a single square's completions without downloading the docs. */
export async function getCompletionCount(cardId: string, squareId: string): Promise<number> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  const count = await completions.where("squareId", "==", squareId).count().get();
  return count.data().count;
}

/**
 * Adds a completion doc for any square kind with the given date and note.
 * `completedAt` and `note` are left off the doc when `null`; `loggedAt` is
 * always written. Returns the new doc's id.
 */
export async function createCompletion(
  cardId: string,
  squareId: string,
  data: { completedAt: Date | null; note: string | null; loggedAt: Date },
): Promise<string> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  const ref = await completions.add({
    squareId,
    loggedAt: data.loggedAt,
    ...(data.completedAt !== null ? { completedAt: data.completedAt } : {}),
    ...(data.note !== null ? { note: data.note } : {}),
  });
  return ref.id;
}

/** Deletes a single completion doc. Its photo, if any, is the caller's to remove. */
export async function deleteCompletion(cardId: string, completionId: string): Promise<void> {
  await db.collection("cards").doc(cardId).collection("completions").doc(completionId).delete();
}

/**
 * Removes the most recent completion for a counter square, given the docs
 * the caller already fetched via `getSortedCompletionDocs`. Returns the
 * resulting completion count.
 */
export async function removeLatestCompletion(sorted: QueryDocumentSnapshot[]): Promise<number> {
  if (sorted.length > 0) {
    await sorted[0].ref.delete();
  }

  return Math.max(sorted.length - 1, 0);
}

/** Reads all completion docs for a single square, most recent first (by `completedAt`, else `loggedAt`). */
export async function getCompletionsForSquare(
  cardId: string,
  squareId: string,
): Promise<Completion[]> {
  const sorted = await getSortedCompletionDocs(cardId, squareId);
  return sorted.map(toCompletion);
}

/**
 * Updates the completedAt date of a single completion doc; `null` removes the
 * date. A legacy doc without `loggedAt` gets it backfilled from its old
 * `completedAt` so it keeps its place in the order.
 */
export async function updateCompletionDate(
  cardId: string,
  completionId: string,
  completedAt: Date | null,
): Promise<void> {
  const ref = db.collection("cards").doc(cardId).collection("completions").doc(completionId);
  if (completedAt !== null) {
    await ref.update({ completedAt });
    return;
  }

  const data = (await ref.get()).data() as
    { completedAt?: Timestamp; loggedAt?: Timestamp } | undefined;
  await ref.update({
    completedAt: FieldValue.delete(),
    ...(!data?.loggedAt && data?.completedAt ? { loggedAt: data.completedAt } : {}),
  });
}

/** Updates or clears the note on a single completion doc; `null` removes the field entirely. */
export async function updateCompletionNote(
  cardId: string,
  completionId: string,
  note: string | null,
): Promise<void> {
  await db
    .collection("cards")
    .doc(cardId)
    .collection("completions")
    .doc(completionId)
    .update({ note: note ? note : FieldValue.delete() });
}

/** Updates or clears the photo path on a single completion doc; `null` removes the field entirely. */
export async function updateCompletionPhoto(
  cardId: string,
  completionId: string,
  photoPath: string | null,
): Promise<void> {
  await db
    .collection("cards")
    .doc(cardId)
    .collection("completions")
    .doc(completionId)
    .update({ photoPath: photoPath ? photoPath : FieldValue.delete() });
}
