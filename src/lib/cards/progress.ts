import { latestCompletedAt } from "@/lib/completion-order";
import type { Square } from "@/lib/firestore/cards";
import type { Completion } from "@/lib/firestore/completions";

export interface CardProgress {
  /**
   * Sum of per-square progress credit (0–1 each), not a whole-square count — a
   * COUNTER square at 7/10 contributes 0.7. Only fully-done squares (see
   * `isSquareDone`) count toward `hasBingo`/`isBlackout`.
   */
  completedCount: number;
  totalCount: number;
  hasBingo: boolean;
  isBlackout: boolean;
}

/** A square is done when it's the free space or its completion count reaches its goal (CHECK squares have goal 1). */
function isSquareDone(square: Square, count: number): boolean {
  return square.isFreeSpace || count >= square.goal;
}

/** Fractional progress credit for a non-free-space square: 0–1, proportional to count/goal (CHECK squares have goal 1, so this is still binary for them). */
function squareCredit(square: Square, count: number): number {
  return Math.min(count / square.goal, 1);
}

export type BingoLineType = "row" | "column" | "diagonal";

export interface BingoLine {
  type: BingoLineType;
  /** Row/column index for row/column lines; 0 = main diagonal, 1 = anti-diagonal for diagonal lines. */
  index: number;
}

/**
 * Returns every completed row, column, and diagonal for a grid, using row-major
 * positions (matches freeSpacePosition's layout: position = row * gridSize + col).
 */
export function getBingoLines(gridSize: number, doneByPosition: Map<number, boolean>): BingoLine[] {
  const isDone = (row: number, col: number) => doneByPosition.get(row * gridSize + col) ?? false;
  const lines: BingoLine[] = [];

  for (let row = 0; row < gridSize; row++) {
    if (Array.from({ length: gridSize }, (_, col) => isDone(row, col)).every(Boolean)) {
      lines.push({ type: "row", index: row });
    }
  }
  for (let col = 0; col < gridSize; col++) {
    if (Array.from({ length: gridSize }, (_, row) => isDone(row, col)).every(Boolean)) {
      lines.push({ type: "column", index: col });
    }
  }
  if (Array.from({ length: gridSize }, (_, i) => isDone(i, i)).every(Boolean)) {
    lines.push({ type: "diagonal", index: 0 });
  }
  if (Array.from({ length: gridSize }, (_, i) => isDone(i, gridSize - 1 - i)).every(Boolean)) {
    lines.push({ type: "diagonal", index: 1 });
  }

  return lines;
}

/** Tallies how many completions each square has. */
export function countCompletionsBySquare(completions: Completion[]): Record<string, number> {
  return completions.reduce<Record<string, number>>((counts, completion) => {
    counts[completion.squareId] = (counts[completion.squareId] ?? 0) + 1;
    return counts;
  }, {});
}

export interface GridCompletionState {
  /** CHECK squares with at least one completion. */
  completedSquareIds: string[];
  counts: Record<string, number>;
  /**
   * Each square's most recent dated `completedAt`, as an ISO 8601 string;
   * squares with no dated completion, and redacted squares, are omitted.
   */
  latestCompletionDates: Record<string, string>;
}

/** Shapes a card's completions into the initial state `BingoGrid` renders from. */
export function buildGridCompletionState(
  squares: Square[],
  completions: Completion[],
): GridCompletionState {
  const checkSquareIds = new Set(
    squares.filter((square) => square.kind === "CHECK").map((square) => square.id),
  );
  const completedSquareIds = completions
    .filter((completion) => checkSquareIds.has(completion.squareId))
    .map((completion) => completion.squareId);
  const completionsBySquareId: Record<string, Completion[]> = {};
  for (const completion of completions) {
    (completionsBySquareId[completion.squareId] ??= []).push(completion);
  }
  // These dates reach the browser, so a friend gets none for a hidden square.
  const redactedSquareIds = new Set(
    squares.filter((square) => square.isRedacted).map((square) => square.id),
  );
  const latestCompletionDates: Record<string, string> = {};
  for (const [squareId, squareCompletions] of Object.entries(completionsBySquareId)) {
    if (redactedSquareIds.has(squareId)) continue;
    const latest = latestCompletedAt(squareCompletions);
    if (latest) latestCompletionDates[squareId] = latest;
  }

  return {
    completedSquareIds,
    counts: countCompletionsBySquare(completions),
    latestCompletionDates,
  };
}

/** Computes how many of a card's squares are done and whether a bingo line is complete. */
export function computeCardProgress(
  gridSize: number,
  squares: Square[],
  completions: Completion[],
): CardProgress {
  return computeCardProgressFromCounts(gridSize, squares, countCompletionsBySquare(completions));
}

/** `computeCardProgress` from per-square completion counts, for callers that never load the completion docs. */
export function computeCardProgressFromCounts(
  gridSize: number,
  squares: Square[],
  countsBySquareId: Record<string, number>,
): CardProgress {
  const doneByPosition = new Map<number, boolean>();
  let completedCount = 0;
  let totalCount = 0;
  for (const square of squares) {
    const count = countsBySquareId[square.id] ?? 0;
    doneByPosition.set(square.position, isSquareDone(square, count));
    if (square.isFreeSpace) continue;
    completedCount += squareCredit(square, count);
    totalCount += 1;
  }

  return {
    completedCount,
    totalCount,
    hasBingo: getBingoLines(gridSize, doneByPosition).length > 0,
    isBlackout: totalCount > 0 && completedCount === totalCount,
  };
}
