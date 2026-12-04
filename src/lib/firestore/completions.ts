import { FieldValue, type QueryDocumentSnapshot, type Timestamp } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";

export interface Completion {
  id: string;
  squareId: string;
  completedAt: Date;
  note?: string;
  photoPath?: string;
}

function toCompletion(doc: QueryDocumentSnapshot): Completion {
  const data = doc.data() as {
    squareId: string;
    completedAt: Timestamp;
    note?: string;
    photoPath?: string;
  };
  return {
    id: doc.id,
    squareId: data.squareId,
    completedAt: data.completedAt.toDate(),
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
  return existing.docs.sort(
    (a, b) =>
      (b.data().completedAt as Timestamp).toMillis() -
      (a.data().completedAt as Timestamp).toMillis(),
  );
}

/** Reads all completion docs for a card. */
export async function getCompletions(cardId: string): Promise<Completion[]> {
  const snapshot = await db.collection("cards").doc(cardId).collection("completions").get();
  return snapshot.docs.map(toCompletion);
}

/** Counts a single square's completions without downloading the docs. */
export async function getCompletionCount(cardId: string, squareId: string): Promise<number> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  const count = await completions.where("squareId", "==", squareId).count().get();
  return count.data().count;
}

/** Toggles a square's completion: deletes an existing completion or creates a new one. Returns the resulting completed state. */
export async function toggleCompletion(cardId: string, squareId: string): Promise<boolean> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  const existing = await completions.where("squareId", "==", squareId).limit(1).get();

  if (!existing.empty) {
    await existing.docs[0].ref.delete();
    return false;
  }

  await completions.add({ squareId, completedAt: new Date() });
  return true;
}

/**
 * Logs a new completion for a counter square. Returns the resulting
 * completion count, derived from `currentCount` rather than re-querying.
 */
export async function addCompletion(
  cardId: string,
  squareId: string,
  currentCount: number,
): Promise<number> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  await completions.add({ squareId, completedAt: new Date() });
  return currentCount + 1;
}

/**
 * Adds a completion doc for any square kind with the given date and note
 * (`note` is left off the doc when `null`). Returns the new doc's id.
 */
export async function createCompletion(
  cardId: string,
  squareId: string,
  data: { completedAt: Date; note: string | null },
): Promise<string> {
  const completions = db.collection("cards").doc(cardId).collection("completions");
  const ref = await completions.add({
    squareId,
    completedAt: data.completedAt,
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
export async function removeLatestCompletion(
  sorted: QueryDocumentSnapshot[],
): Promise<number> {
  if (sorted.length > 0) {
    await sorted[0].ref.delete();
  }

  return Math.max(sorted.length - 1, 0);
}

/** Reads all completion docs for a single square, sorted by completedAt descending (most recent first). */
export async function getCompletionsForSquare(
  cardId: string,
  squareId: string,
): Promise<Completion[]> {
  const sorted = await getSortedCompletionDocs(cardId, squareId);
  return sorted.map(toCompletion);
}

/** Updates the completedAt date of a single completion doc. */
export async function updateCompletionDate(
  cardId: string,
  completionId: string,
  completedAt: Date,
): Promise<void> {
  await db
    .collection("cards")
    .doc(cardId)
    .collection("completions")
    .doc(completionId)
    .update({ completedAt });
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
