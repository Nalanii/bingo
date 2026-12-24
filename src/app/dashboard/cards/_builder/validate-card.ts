import {
  CARD_GRID_SIZES,
  freeSpacePosition,
  isValidGridSize,
  squareCount,
  type CardGridSize,
} from "@/lib/cards/grid";
import type { CardLayout, DraftFields, Square } from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "./positions";
import {
  LABEL_MAX_LENGTH,
  validateCustomFreeSpaceLabel,
  validateSquareKindAndGoal,
  validateSquareVisibility,
  type CardSettings,
  type SquareDraft,
} from "./types";

/** The most squares a draft may hold: the largest grid without a free space. */
const MAX_DRAFT_SQUARES = squareCount(Math.max(...CARD_GRID_SIZES), false);

/** A fully validated card, ready to be written as a finished (ACTIVE) card. */
export type ValidatedCard = {
  name: string;
  gridSize: CardGridSize;
  hasFreeSpace: boolean;
  layout: CardLayout;
  visibleToFriends: boolean;
  squares: Square[];
};

/** Full validation of a finished card, shared by saveCard and publishDraft. */
export function validateFinishedCard(
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): { ok: true; card: ValidatedCard } | { ok: false; error: string } {
  if (!isValidGridSize(settings.gridSize)) {
    return { ok: false, error: "Invalid grid size." };
  }
  if (typeof settings.hasFreeSpace !== "boolean") {
    return { ok: false, error: "Invalid free space." };
  }
  if (settings.layout !== "RANDOM" && settings.layout !== "SET") {
    return { ok: false, error: "Invalid layout." };
  }
  if (typeof settings.name !== "string" || !settings.name.trim()) {
    return { ok: false, error: "Give your card a name." };
  }
  if (typeof settings.visibleToFriends !== "boolean") {
    return { ok: false, error: "Invalid friend visibility." };
  }
  const customVisibilityError = validateSquareVisibility(settings.customFreeSpaceHiddenFromFriends);
  if (customVisibilityError) {
    return { ok: false, error: customVisibilityError };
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

  if (!Array.isArray(squares) || squares.length !== expectedCount) {
    return { ok: false, error: "Square count doesn't match the grid size." };
  }

  const seenPositions = new Set<number>();

  for (const square of squares) {
    if (
      typeof square !== "object" ||
      square === null ||
      typeof square.label !== "string" ||
      !square.label.trim()
    ) {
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

    const squareError =
      validateSquareKindAndGoal(square) ?? validateSquareVisibility(square.hiddenFromFriends);
    if (squareError) {
      return { ok: false, error: squareError };
    }
  }

  const builtSquares: Square[] = squares.map((square, index) => ({
    id: `sq-${index}`,
    position: square.position,
    label: square.label.trim(),
    kind: square.kind,
    goal: square.goal,
    isFreeSpace: false,
    ...(square.hiddenFromFriends && { hiddenFromFriends: true }),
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
            ...(settings.customFreeSpaceHiddenFromFriends && { hiddenFromFriends: true }),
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

  return {
    ok: true,
    card: {
      name: settings.name.trim(),
      gridSize: settings.gridSize,
      hasFreeSpace: settings.hasFreeSpace,
      layout: settings.layout,
      visibleToFriends: settings.visibleToFriends,
      squares: builtSquares,
    },
  };
}

/** Lighter validation for a draft: only a name is required; empty labels are fine. */
export function validateDraft(
  settings: CardSettings,
  squares: SquareDraft[],
): { ok: true; fields: DraftFields } | { ok: false; error: string } {
  if (!isValidGridSize(settings.gridSize)) {
    return { ok: false, error: "Invalid grid size." };
  }
  if (typeof settings.hasFreeSpace !== "boolean") {
    return { ok: false, error: "Invalid free space." };
  }
  if (settings.layout !== "RANDOM" && settings.layout !== "SET") {
    return { ok: false, error: "Invalid layout." };
  }
  if (typeof settings.name !== "string" || !settings.name.trim()) {
    return { ok: false, error: "Give your card a name." };
  }
  const name = settings.name.trim();
  if (name.length > LABEL_MAX_LENGTH) {
    return { ok: false, error: "Card name is too long." };
  }
  if (typeof settings.visibleToFriends !== "boolean") {
    return { ok: false, error: "Invalid friend visibility." };
  }
  const customVisibilityError = validateSquareVisibility(settings.customFreeSpaceHiddenFromFriends);
  if (customVisibilityError) {
    return { ok: false, error: customVisibilityError };
  }
  const customLabel = settings.customFreeSpaceLabel ?? null;
  if (customLabel !== null && typeof customLabel !== "string") {
    return { ok: false, error: "Invalid custom free space." };
  }
  if (customLabel !== null) {
    if (!settings.hasFreeSpace) {
      return { ok: false, error: "A custom free space needs the free space turned on." };
    }
    if (customLabel.trim().length > LABEL_MAX_LENGTH) {
      return { ok: false, error: "Custom free space text is too long." };
    }
  }

  // Up to the largest grid's capacity, not this grid's: a draft keeps squares
  // beyond a shrunken grid so growing it back doesn't lose them.
  if (!Array.isArray(squares) || squares.length > MAX_DRAFT_SQUARES) {
    return { ok: false, error: "Too many squares for this grid." };
  }

  const cleaned: SquareDraft[] = [];
  for (const square of squares) {
    if (typeof square !== "object" || square === null || typeof square.label !== "string") {
      return { ok: false, error: "Invalid square label." };
    }
    const label = square.label.trim();
    if (label.length > LABEL_MAX_LENGTH) {
      return { ok: false, error: "Square label is too long." };
    }
    const squareError =
      validateSquareKindAndGoal(square) ?? validateSquareVisibility(square.hiddenFromFriends);
    if (squareError) {
      return { ok: false, error: squareError };
    }
    cleaned.push({
      label,
      kind: square.kind,
      goal: square.goal,
      ...(square.hiddenFromFriends && { hiddenFromFriends: true }),
    });
  }

  return {
    ok: true,
    fields: {
      name,
      gridSize: settings.gridSize,
      hasFreeSpace: settings.hasFreeSpace,
      layout: settings.layout,
      visibleToFriends: settings.visibleToFriends,
      customFreeSpaceLabel: customLabel === null ? null : customLabel.trim(),
      customFreeSpaceHiddenFromFriends:
        customLabel !== null && settings.customFreeSpaceHiddenFromFriends === true,
      squares: cleaned,
    },
  };
}
