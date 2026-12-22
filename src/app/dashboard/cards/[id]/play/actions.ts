"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { getUser, getUserCheckingRevocation } from "@/lib/auth";
import { ARCHIVED_CARD_ERROR, getOwnedCard } from "@/lib/cards/access";
import { isCardArchived } from "@/lib/cards/archive";
import { parseLogCompletionForm } from "@/lib/completion-log";
import { readCompletionHistory, type CompletionHistoryEntry } from "@/lib/completion-history";
import { MAX_NOTE_LENGTH } from "@/lib/completion-notes";
import {
  ALLOWED_PHOTO_TYPES_LABEL,
  MAX_PHOTO_SIZE_BYTES,
  isAllowedPhotoType,
} from "@/lib/completion-photos";
import { getCard, unarchiveCard as unarchiveCardDoc, type Square } from "@/lib/firestore/cards";
import {
  completionCountsTag,
  createCompletion,
  deleteCompletion,
  getCompletionCount,
  getCompletionsForSquare,
  getSortedCompletionDocs,
  removeLatestCompletion,
  updateCompletionDate,
  updateCompletionNote,
  updateCompletionPhoto,
  type Completion,
} from "@/lib/firestore/completions";
import {
  COMPLETION_PHOTO_CONTENT_TYPE,
  completionPhotoPath,
  deleteCompletionPhoto,
  getCompletionPhotoSignedUrl,
  normalizeCompletionPhoto,
  uploadCompletionPhoto,
} from "@/lib/firebase/storage";

const UNREADABLE_PHOTO_ERROR = "We couldn't read that photo. Try a different one.";

/** `{ expire: 1 }`, not `updateTag`: a nonzero expire skips re-rendering the play route on every tap. */
function invalidateCompletionCounts(cardId: string): void {
  revalidateTag(completionCountsTag(cardId), { expire: 1 });
}

/**
 * Re-encodes an uploaded photo for storage (strips EXIF/GPS metadata, applies
 * orientation, caps its size), or returns null if it isn't a readable image.
 */
async function readCompletionPhoto(file: File, caller: string): Promise<Buffer | null> {
  try {
    return await normalizeCompletionPhoto(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    console.error(`${caller}: failed to read photo`, error);
    return null;
  }
}

export type CounterProgressResult = { ok: true; count: number } | { ok: false; error: string };

export type { CompletionHistoryEntry };

export type CompletionHistoryResult =
  { ok: true; entries: CompletionHistoryEntry[] } | { ok: false; error: string };

export type UpdateCompletionDateResult = { ok: true } | { ok: false; error: string };

export type UploadCompletionPhotoResult =
  { ok: true; photoUrl: string } | { ok: false; error: string };

export type RemoveCompletionPhotoResult = { ok: true } | { ok: false; error: string };

export type LogCompletionResult =
  { ok: true; entry: CompletionHistoryEntry } | { ok: false; error: string };

export type UndoCompletionResult = { ok: true } | { ok: false; error: string };

export type UnarchiveCardResult = { ok: true } | { ok: false; error: string };

/**
 * How a square is being accessed. `"write"` checks the session hasn't been
 * revoked and refuses an archived (view-only) card; `"read"` uses the cheaper
 * session lookup and allows archived cards.
 */
type SquareAccess = "write" | "read";

/**
 * Resolves and validates a square on a card the current user owns, or an
 * error. The user lookup and `getCard` don't depend on each other, so they run
 * concurrently rather than as two sequential round-trips.
 */
async function getOwnedSquare(
  cardId: string,
  squareId: string,
  access: SquareAccess = "write",
): Promise<{ ok: true; square: Square } | { ok: false; error: string }> {
  const lookupUser = access === "write" ? getUserCheckingRevocation : getUser;
  const [user, card] = await Promise.all([lookupUser(), getCard(cardId)]);

  if (!user) {
    return { ok: false, error: "You need to sign in to update a card." };
  }

  if (!card || card.ownerId !== user.uid || card.status === "DRAFT") {
    return { ok: false, error: "Card not found." };
  }

  if (access === "write" && isCardArchived(card)) {
    return { ok: false, error: ARCHIVED_CARD_ERROR };
  }

  const square = card.squares.find((square) => square.id === squareId);
  if (!square) {
    return { ok: false, error: "Square not found." };
  }

  return { ok: true, square };
}

/**
 * Logs a completion (date, optional note, optional photo) for a CHECK or
 * COUNTER square the current user owns. If the photo can't be saved, the new
 * completion is deleted again so no half-made entry is left behind.
 */
export async function logSquareCompletion(
  cardId: string,
  squareId: string,
  formData: FormData,
): Promise<LogCompletionResult> {
  try {
    const resolved = await getOwnedSquare(cardId, squareId);
    if (!resolved.ok) return resolved;
    const { square } = resolved;

    if (square.isFreeSpace) {
      return { ok: false, error: "Free space can't be logged." };
    }

    const count = await getCompletionCount(cardId, squareId);
    if (square.kind === "CHECK" && count > 0) {
      return { ok: false, error: "Already completed." };
    }
    if (square.kind === "COUNTER" && count >= square.goal) {
      return { ok: false, error: "Goal already reached." };
    }

    const now = new Date();
    const parsed = parseLogCompletionForm(formData, now);
    if (!parsed.ok) return parsed;
    const { completedAt, note, photo } = parsed.value;

    // Read the photo before creating the completion, so an unreadable image
    // is rejected without writing anything.
    const photoBuffer = photo ? await readCompletionPhoto(photo, "logSquareCompletion") : null;
    if (photo && !photoBuffer) {
      return { ok: false, error: UNREADABLE_PHOTO_ERROR };
    }

    const completionId = await createCompletion(cardId, squareId, {
      completedAt,
      note,
      loggedAt: now,
    });
    invalidateCompletionCounts(cardId);
    const entry: CompletionHistoryEntry = {
      id: completionId,
      completedAt: completedAt ? completedAt.toISOString() : null,
      loggedAt: now.toISOString(),
      ...(note !== null ? { note } : {}),
    };
    if (!photoBuffer) {
      return { ok: true, entry };
    }

    const path = completionPhotoPath(cardId, completionId, COMPLETION_PHOTO_CONTENT_TYPE);
    try {
      await uploadCompletionPhoto(path, photoBuffer, COMPLETION_PHOTO_CONTENT_TYPE);
      await updateCompletionPhoto(cardId, completionId, path);
    } catch (error) {
      console.error("logSquareCompletion: failed to save photo, rolling back", error);
      await deleteCompletion(cardId, completionId);
      invalidateCompletionCounts(cardId);
      try {
        await deleteCompletionPhoto(path);
      } catch (cleanupError) {
        console.error("logSquareCompletion: failed to delete orphaned photo", cleanupError);
      }
      return { ok: false, error: "Couldn't save the photo. Try again." };
    }

    return { ok: true, entry: { ...entry, photoUrl: await getCompletionPhotoSignedUrl(path) } };
  } catch (error) {
    console.error("logSquareCompletion: failed to log completion", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Undoes a CHECK square's completion (and deletes its photo) for a card the current user owns. */
export async function undoSquareCompletion(
  cardId: string,
  squareId: string,
): Promise<UndoCompletionResult> {
  try {
    const resolved = await getOwnedSquare(cardId, squareId);
    if (!resolved.ok) return resolved;

    if (resolved.square.kind !== "CHECK") {
      return { ok: false, error: "Only check squares can be undone this way." };
    }

    const completions = await getCompletionsForSquare(cardId, squareId);
    await Promise.all(
      completions.map(async (completion) => {
        await deleteCompletion(cardId, completion.id);
        // Invalidated per delete, so a later failure can't leave a stale count behind.
        invalidateCompletionCounts(cardId);
        if (completion.photoPath) {
          await deleteCompletionPhoto(completion.photoPath);
        }
      }),
    );
    return { ok: true };
  } catch (error) {
    console.error("undoSquareCompletion: failed to undo completion", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Resolves and validates a COUNTER square the current user owns, or an error. */
async function getOwnedCounterSquare(
  cardId: string,
  squareId: string,
): Promise<{ ok: true; square: Square } | { ok: false; error: string }> {
  const resolved = await getOwnedSquare(cardId, squareId);
  if (!resolved.ok) return resolved;

  if (resolved.square.kind !== "COUNTER") {
    return { ok: false, error: "Only counter squares can be incremented or decremented." };
  }

  return resolved;
}

/** Removes the most recent Completion for a COUNTER square, decrementing its progress. */
export async function decrementSquareProgress(
  cardId: string,
  squareId: string,
): Promise<CounterProgressResult> {
  const resolved = await getOwnedCounterSquare(cardId, squareId);
  if (!resolved.ok) return resolved;

  try {
    const sorted = await getSortedCompletionDocs(cardId, squareId);
    if (sorted.length <= 0) {
      return { ok: false, error: "No progress to remove yet." };
    }

    const removedPhotoPath = sorted[0].data().photoPath as string | undefined;
    const count = await removeLatestCompletion(sorted);
    invalidateCompletionCounts(cardId);

    if (removedPhotoPath) {
      await deleteCompletionPhoto(removedPhotoPath);
    }

    return { ok: true, count };
  } catch (error) {
    console.error("decrementSquareProgress: failed to remove completion", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Reads a square's completion history for a card the current user owns. */
export async function getSquareCompletionHistory(
  cardId: string,
  squareId: string,
): Promise<CompletionHistoryResult> {
  const resolved = await getOwnedSquare(cardId, squareId, "read");
  if (!resolved.ok) return resolved;

  try {
    return { ok: true, entries: await readCompletionHistory(cardId, squareId) };
  } catch (error) {
    console.error("getSquareCompletionHistory: failed to read completion history", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/**
 * Updates the completed-at date of a single completion for a square the
 * current user owns; `null` clears the date.
 */
export async function updateSquareCompletionDate(
  cardId: string,
  squareId: string,
  completionId: string,
  completedAt: string | null,
): Promise<UpdateCompletionDateResult> {
  const resolved = await getOwnedSquare(cardId, squareId);
  if (!resolved.ok) return resolved;

  let date: Date | null = null;
  if (completedAt !== null) {
    date = new Date(completedAt);
    if (isNaN(date.getTime())) {
      return { ok: false, error: "Enter a valid date." };
    }
    if (date.getTime() > Date.now()) {
      return { ok: false, error: "Completion date can't be in the future." };
    }
  }

  try {
    const completions = await getCompletionsForSquare(cardId, squareId);
    if (!completions.some((completion) => completion.id === completionId)) {
      return { ok: false, error: "Completion not found." };
    }

    await updateCompletionDate(cardId, completionId, date);
    return { ok: true };
  } catch (error) {
    console.error("updateSquareCompletionDate: failed to update completion date", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Updates or clears the note on a single completion for a square the current user owns. */
export async function updateSquareCompletionNote(
  cardId: string,
  squareId: string,
  completionId: string,
  note: string,
): Promise<UpdateCompletionDateResult> {
  const resolved = await getOwnedSquare(cardId, squareId);
  if (!resolved.ok) return resolved;

  const trimmed = note.trim();
  if (trimmed.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: `Note is too long (max ${MAX_NOTE_LENGTH} characters).` };
  }

  try {
    const completions = await getCompletionsForSquare(cardId, squareId);
    if (!completions.some((completion) => completion.id === completionId)) {
      return { ok: false, error: "Completion not found." };
    }

    await updateCompletionNote(cardId, completionId, trimmed.length > 0 ? trimmed : null);
    return { ok: true };
  } catch (error) {
    console.error("updateSquareCompletionNote: failed to update completion note", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Resolves a single completion by id for a square the caller already owns, or an error. */
async function getOwnedCompletion(
  cardId: string,
  squareId: string,
  completionId: string,
): Promise<{ ok: true; completion: Completion } | { ok: false; error: string }> {
  const completions = await getCompletionsForSquare(cardId, squareId);
  const completion = completions.find((completion) => completion.id === completionId);
  if (!completion) {
    return { ok: false, error: "Completion not found." };
  }
  return { ok: true, completion };
}

/** Uploads (or replaces) the photo on a single completion for a square the current user owns. */
export async function uploadSquareCompletionPhoto(
  cardId: string,
  squareId: string,
  completionId: string,
  formData: FormData,
): Promise<UploadCompletionPhotoResult> {
  const resolved = await getOwnedSquare(cardId, squareId);
  if (!resolved.ok) return resolved;

  const file = formData.get("photo");
  if (!(file instanceof File)) {
    return { ok: false, error: "No photo was provided." };
  }
  if (!isAllowedPhotoType(file.type)) {
    return { ok: false, error: `Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.` };
  }
  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return {
      ok: false,
      error: `Photo is too large (max ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)}MB).`,
    };
  }

  const photoBuffer = await readCompletionPhoto(file, "uploadSquareCompletionPhoto");
  if (!photoBuffer) {
    return { ok: false, error: UNREADABLE_PHOTO_ERROR };
  }

  try {
    const resolvedCompletion = await getOwnedCompletion(cardId, squareId, completionId);
    if (!resolvedCompletion.ok) return resolvedCompletion;
    const { completion: existing } = resolvedCompletion;

    const path = completionPhotoPath(cardId, completionId, COMPLETION_PHOTO_CONTENT_TYPE);
    await uploadCompletionPhoto(path, photoBuffer, COMPLETION_PHOTO_CONTENT_TYPE);
    await updateCompletionPhoto(cardId, completionId, path);

    if (existing.photoPath && existing.photoPath !== path) {
      await deleteCompletionPhoto(existing.photoPath);
    }

    const photoUrl = await getCompletionPhotoSignedUrl(path);
    return { ok: true, photoUrl };
  } catch (error) {
    console.error("uploadSquareCompletionPhoto: failed to upload photo", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Removes the photo from a single completion for a square the current user owns. */
export async function removeSquareCompletionPhoto(
  cardId: string,
  squareId: string,
  completionId: string,
): Promise<RemoveCompletionPhotoResult> {
  const resolved = await getOwnedSquare(cardId, squareId);
  if (!resolved.ok) return resolved;

  try {
    const resolvedCompletion = await getOwnedCompletion(cardId, squareId, completionId);
    if (!resolvedCompletion.ok) return resolvedCompletion;
    const { completion: existing } = resolvedCompletion;

    if (existing.photoPath) {
      await deleteCompletionPhoto(existing.photoPath);
    }
    await updateCompletionPhoto(cardId, completionId, null);
    return { ok: true };
  } catch (error) {
    console.error("removeSquareCompletionPhoto: failed to remove photo", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/**
 * Unarchives a card the current user owns, making it playable again. Uses the
 * read-only owner check, since the card is archived. Unarchiving a card that
 * isn't archived is a harmless no-op.
 */
export async function unarchiveCard(cardId: string): Promise<UnarchiveCardResult> {
  const resolved = await getOwnedCard(cardId);
  if (!resolved.ok) return resolved;

  try {
    await unarchiveCardDoc(cardId, resolved.card.ownerId);
  } catch (error) {
    console.error("unarchiveCard: failed to unarchive card", error);
    return { ok: false, error: "Something went wrong unarchiving your card. Try again." };
  }

  revalidatePath(`/dashboard/cards/${cardId}/play`);
  return { ok: true };
}
