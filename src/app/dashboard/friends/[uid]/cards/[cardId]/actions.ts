"use server";

import { getFriendCard } from "@/lib/cards/access";
import { readCompletionHistory } from "@/lib/completion-history";
import type { CompletionHistoryResult } from "@/app/dashboard/cards/[id]/play/actions";

/**
 * Reads a square's completion history for a friend's card the current user may
 * view. Read-only; failed access checks all return the same generic error.
 */
export async function getFriendSquareCompletionHistory(
  friendUid: string,
  cardId: string,
  squareId: string,
): Promise<CompletionHistoryResult> {
  const resolved = await getFriendCard(friendUid, cardId);
  if (!resolved.ok) return resolved;

  // A redacted square's history (dates, notes, photos) is as private as its label.
  const square = resolved.card.squares.find((candidate) => candidate.id === squareId);
  if (!square || square.isRedacted) {
    return { ok: false, error: "Square not found." };
  }

  try {
    return { ok: true, entries: await readCompletionHistory(cardId, squareId) };
  } catch (error) {
    console.error("getFriendSquareCompletionHistory: failed to read completion history", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
