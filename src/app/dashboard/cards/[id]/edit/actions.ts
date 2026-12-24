"use server";

import { redirect } from "next/navigation";
import { getOwnedCard, getOwnedWritableCard } from "@/lib/cards/access";
import {
  archiveCard as archiveCardDoc,
  deleteCard as deleteCardDoc,
  updateCard as updateCardDoc,
  type Square,
} from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../../_builder/positions";
import {
  validateCustomFreeSpaceLabel,
  validateSquareKindAndGoal,
  validateSquareVisibility,
  type CardSettings,
  type SaveCardResult,
} from "../../_builder/types";

/** Validates a builder draft and persists it as an update to an existing card. */
export async function updateCard(
  cardId: string,
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): Promise<SaveCardResult> {
  const resolved = await getOwnedWritableCard(cardId);
  if (!resolved.ok) return resolved;
  const { card } = resolved;

  if (settings.layout !== "RANDOM" && settings.layout !== "SET") {
    return { ok: false, error: "Invalid layout." };
  }
  if (!settings.name.trim()) {
    return { ok: false, error: "Give your card a name." };
  }
  if (typeof settings.visibleToFriends !== "boolean") {
    return { ok: false, error: "Invalid friend visibility." };
  }

  const customVisibilityError = validateSquareVisibility(settings.customFreeSpaceHiddenFromFriends);
  if (customVisibilityError) {
    return { ok: false, error: customVisibilityError };
  }

  const customSquare = card.squares.find((square) => square.isCustomFreeSpace);
  let customLabel: string | null = null;
  if (customSquare) {
    const customError = validateCustomFreeSpaceLabel(settings.customFreeSpaceLabel);
    if (customError) {
      return { ok: false, error: customError };
    }
    customLabel = (settings.customFreeSpaceLabel as string).trim();
  } else if (
    settings.customFreeSpaceLabel !== null &&
    settings.customFreeSpaceLabel !== undefined
  ) {
    return { ok: false, error: "Free space can't be changed after a card is created." };
  }

  const existingSquares = card.squares.filter(
    (square) => !square.isFreeSpace && !square.isCustomFreeSpace,
  );
  const existingPositions = new Set(existingSquares.map((square) => square.position));
  // Each id is taken out as a submitted square claims it, so none is used twice.
  const unusedIds = new Set(existingSquares.map((square) => square.id));

  if (squares.length !== existingSquares.length) {
    return { ok: false, error: "Square layout doesn't match this card." };
  }

  const seenPositions = new Set<number>();
  const updatedSquares: Square[] = [];

  for (const square of squares) {
    if (!square.label.trim()) {
      return { ok: false, error: "Every square needs a label." };
    }
    if (!existingPositions.has(square.position)) {
      return { ok: false, error: "Square layout doesn't match this card." };
    }
    if (seenPositions.has(square.position)) {
      return { ok: false, error: "Duplicate square position." };
    }
    seenPositions.add(square.position);
    if (square.id === undefined || !unusedIds.delete(square.id)) {
      return { ok: false, error: "Square layout doesn't match this card." };
    }

    const squareError =
      validateSquareKindAndGoal(square) ?? validateSquareVisibility(square.hiddenFromFriends);
    if (squareError) {
      return { ok: false, error: squareError };
    }
    // The id comes from the client with its content, not from the position:
    // completions are keyed by it, so reordering must not swap them around.
    updatedSquares.push({
      id: square.id,
      position: square.position,
      label: square.label.trim(),
      kind: square.kind,
      goal: square.goal,
      isFreeSpace: false,
      ...(square.hiddenFromFriends && { hiddenFromFriends: true }),
    });
  }

  const freeSpaceSquare = card.squares.find((square) => square.isFreeSpace);
  if (freeSpaceSquare) {
    updatedSquares.push(freeSpaceSquare);
  }
  if (customSquare && customLabel !== null) {
    const updatedCustom: Square = { ...customSquare, label: customLabel };
    // The stored square may carry an old flag, so unhiding has to remove it.
    if (settings.customFreeSpaceHiddenFromFriends) {
      updatedCustom.hiddenFromFriends = true;
    } else {
      delete updatedCustom.hiddenFromFriends;
    }
    updatedSquares.push(updatedCustom);
  }

  try {
    await updateCardDoc(cardId, {
      name: settings.name.trim(),
      layout: settings.layout,
      squares: updatedSquares,
      visibleToFriends: settings.visibleToFriends,
    });
  } catch (error) {
    console.error("updateCard: failed to update card", error);
    return { ok: false, error: "Something went wrong saving your card. Try again." };
  }

  redirect("/dashboard");
}

/**
 * Archives a published, not-yet-archived card the current user owns, making
 * it view only. A draft and an already archived card are refused.
 */
export async function archiveCard(cardId: string): Promise<SaveCardResult> {
  const resolved = await getOwnedWritableCard(cardId);
  if (!resolved.ok) return resolved;

  try {
    await archiveCardDoc(cardId, resolved.card.ownerId);
  } catch (error) {
    console.error("archiveCard: failed to archive card", error);
    return { ok: false, error: "Something went wrong archiving your card. Try again." };
  }

  redirect("/dashboard?archived=1");
}

/** Deletes a card the current user owns. Archived cards can be deleted too. */
export async function deleteCard(cardId: string): Promise<SaveCardResult> {
  const resolved = await getOwnedCard(cardId);
  if (!resolved.ok) return resolved;

  try {
    await deleteCardDoc(cardId);
  } catch (error) {
    console.error("deleteCard: failed to delete card", error);
    return { ok: false, error: "Something went wrong deleting your card. Try again." };
  }

  redirect("/dashboard");
}
