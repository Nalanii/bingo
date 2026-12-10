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

  if (!resolved.card.squares.some((square) => square.id === squareId)) {
    return { ok: false, error: "Square not found." };
  }

  try {
    return { ok: true, entries: await readCompletionHistory(cardId, squareId) };
  } catch (error) {
    console.error("getFriendSquareCompletionHistory: failed to read completion history", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
