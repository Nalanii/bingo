import type { CardSettings, SquareDraft } from "./types";

/** Everything the builder edits: what it was loaded with, or what's typed right now. */
export type BuilderValues = { settings: CardSettings; squares: SquareDraft[] };

function comparableSettings(settings: CardSettings) {
  const center = settings.hasFreeSpace ? settings.customFreeSpaceLabel : null;
  return [
    settings.name.trim(),
    settings.gridSize,
    settings.hasFreeSpace,
    settings.layout,
    settings.visibleToFriends,
    center === null ? null : [center.trim(), settings.customFreeSpaceHiddenFromFriends === true],
  ];
}

function isUntouched(square: SquareDraft) {
  return !square.label.trim() && square.kind === "CHECK" && !square.hiddenFromFriends;
}

function comparableSquares(squares: SquareDraft[]) {
  // The squares step pads its list with blank squares up to the grid's count.
  const used = squares.slice(0, squares.findLastIndex((square) => !isUntouched(square)) + 1);
  return used.map(({ label, kind, goal, hiddenFromFriends }) => [
    label.trim(),
    kind,
    goal,
    hiddenFromFriends === true,
  ]);
}

function comparable({ settings, squares }: BuilderValues) {
  return JSON.stringify([comparableSettings(settings), comparableSquares(squares)]);
}

/**
 * Whether the builder holds changes that leaving would lose. Ignores what a
 * save ignores: surrounding whitespace, untouched blank squares at the end and
 * where a shuffled square landed.
 */
export function hasUnsavedChanges(loaded: BuilderValues, current: BuilderValues): boolean {
  return comparable(loaded) !== comparable(current);
}
