import { freeSpacePosition } from "@/lib/cards/grid";
import type { CardSettings, SquareDraft } from "./types";

export type PositionedSquareDraft = SquareDraft & {
  position: number;
  /** The saved square's id, in edit mode only. Completions are keyed by it, so it stays with the content. */
  id?: string;
};

function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Assigns each square a grid position, once. RANDOM cards get a shuffled
 * order; SET cards keep entry order. The result should be persisted as-is so
 * the card's layout stays stable on every future visit.
 */
export function assignPositions(
  squares: SquareDraft[],
  settings: CardSettings,
): PositionedSquareDraft[] {
  const total = settings.gridSize * settings.gridSize;
  const reservedPosition = settings.hasFreeSpace ? freeSpacePosition(settings.gridSize) : -1;

  const availablePositions = Array.from({ length: total }, (_, i) => i).filter(
    (position) => position !== reservedPosition,
  );

  const orderedPositions =
    settings.layout === "RANDOM" ? shuffled(availablePositions) : availablePositions;

  return squares.map((square, index) => ({
    ...square,
    position: orderedPositions[index],
  }));
}

/**
 * Re-attaches each edited square to its original position, by index. Only
 * valid when the square count hasn't changed — grid size and free space are
 * locked during edit, so `squares` and `initialSquares` are always the same
 * length and in the same order, making this a direct pairing rather than a
 * search.
 */
export function attachExistingPositions(
  squares: SquareDraft[],
  initialSquares: PositionedSquareDraft[],
): PositionedSquareDraft[] {
  if (squares.length !== initialSquares.length) {
    throw new Error("attachExistingPositions: squares and initialSquares must be the same length");
  }
  return squares.map((square, index) => ({
    ...square,
    position: initialSquares[index].position,
  }));
}

/**
 * Gives each edited square back its saved id, by index, whatever its position
 * is now. Safe for the same reason as `attachExistingPositions`: edit mode
 * never changes the square count or entry order.
 */
export function attachExistingIds(
  squares: PositionedSquareDraft[],
  initialSquares: PositionedSquareDraft[],
): PositionedSquareDraft[] {
  if (squares.length !== initialSquares.length) {
    throw new Error("attachExistingIds: squares and initialSquares must be the same length");
  }
  return squares.map((square, index) => {
    const { id } = initialSquares[index];
    return id === undefined ? square : { ...square, id };
  });
}
