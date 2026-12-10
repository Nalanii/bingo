import { getCompletionsForSquare } from "@/lib/firestore/completions";
import { getCompletionPhotoSignedUrl } from "@/lib/firebase/storage";

export type CompletionHistoryEntry = {
  id: string;
  /** ISO date, or `null` when the completion has no date. */
  completedAt: string | null;
  loggedAt?: string;
  note?: string;
  photoUrl?: string;
};

/**
 * Reads a square's completions as client-safe entries (ISO dates, signed photo
 * URLs). Performs no access check: callers must authorize the card first.
 */
export async function readCompletionHistory(
  cardId: string,
  squareId: string,
): Promise<CompletionHistoryEntry[]> {
  const completions = await getCompletionsForSquare(cardId, squareId);
  return Promise.all(
    completions.map(async (completion) => ({
      id: completion.id,
      completedAt: completion.completedAt ? completion.completedAt.toISOString() : null,
      loggedAt: completion.loggedAt?.toISOString(),
      note: completion.note,
      photoUrl: completion.photoPath
        ? await getCompletionPhotoSignedUrl(completion.photoPath)
        : undefined,
    })),
  );
}
