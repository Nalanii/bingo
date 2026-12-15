"use server";

import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import { freeSpacePosition, isValidGridSize, squareCount } from "@/lib/cards/grid";
import { createCard, type Square } from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../_builder/positions";
import {
  validateCustomFreeSpaceLabel,
  validateSquareKindAndGoal,
  type CardSettings,
  type SaveCardResult,
} from "../_builder/types";

/** Validates a builder draft and persists it as a new card for the current user. */
export async function saveCard(
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): Promise<SaveCardResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: "You need to sign in to save a card." };
  }

  if (!isValidGridSize(settings.gridSize)) {
    return { ok: false, error: "Invalid grid size." };
  }
  if (settings.layout !== "RANDOM" && settings.layout !== "SET") {
    return { ok: false, error: "Invalid layout." };
  }
  if (!settings.name.trim()) {
    return { ok: false, error: "Give your card a name." };
  }
  if (typeof settings.visibleToFriends !== "boolean") {
    return { ok: false, error: "Invalid friend visibility." };
  }
  const customLabel = settings.customFreeSpaceLabel ?? null;
  if (customLabel !== null && typeof customLabel !== "string") {
    return { ok: false, error: "Invalid custom free space." };
  }
  if (customLabel !== null) {
    if (!settings.hasFreeSpace) {
      return { ok: false, error: "A custom free space needs the free space turned on." };
    }
    const customError = validateCustomFreeSpaceLabel(customLabel);
    if (customError) {
      return { ok: false, error: customError };
    }
  }

  const total = settings.gridSize * settings.gridSize;
  const reservedPosition = settings.hasFreeSpace ? freeSpacePosition(settings.gridSize) : -1;
  const expectedCount = squareCount(settings.gridSize, settings.hasFreeSpace);

  if (squares.length !== expectedCount) {
    return { ok: false, error: "Square count doesn't match the grid size." };
  }

  const seenPositions = new Set<number>();

  for (const square of squares) {
    if (!square.label.trim()) {
      return { ok: false, error: "Every square needs a label." };
    }
    if (
      !Number.isInteger(square.position) ||
      square.position < 0 ||
      square.position >= total ||
      square.position === reservedPosition
    ) {
      return { ok: false, error: "Invalid square position." };
    }
    if (seenPositions.has(square.position)) {
      return { ok: false, error: "Duplicate square position." };
    }
    seenPositions.add(square.position);

    const kindError = validateSquareKindAndGoal(square);
    if (kindError) {
      return { ok: false, error: kindError };
    }
  }

  const builtSquares: Square[] = squares.map((square, index) => ({
    id: `sq-${index}`,
    position: square.position,
    label: square.label.trim(),
    kind: square.kind,
    goal: square.goal,
    isFreeSpace: false,
  }));

  if (settings.hasFreeSpace) {
    builtSquares.push(
      customLabel !== null
        ? {
            id: "free-space",
            position: reservedPosition,
            label: customLabel.trim(),
            kind: "CHECK",
            goal: 1,
            isFreeSpace: false,
            isCustomFreeSpace: true,
          }
        : {
            id: "free-space",
            position: reservedPosition,
            label: "Free space",
            kind: "CHECK",
            goal: 1,
            isFreeSpace: true,
          },
    );
  }

  try {
    await createCard({
      ownerId: user.uid,
      name: settings.name.trim(),
      gridSize: settings.gridSize,
      hasFreeSpace: settings.hasFreeSpace,
      layout: settings.layout,
      squares: builtSquares,
      visibleToFriends: settings.visibleToFriends,
    });
  } catch (error) {
    console.error("saveCard: failed to create card", error);
    return { ok: false, error: "Something went wrong saving your card. Try again." };
  }

  redirect("/dashboard");
}
