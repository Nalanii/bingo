import type { SquareKind } from "@/lib/firestore/cards";

export type CardSettings = {
  name: string;
  gridSize: 3 | 5;
  hasFreeSpace: boolean;
  layout: "RANDOM" | "SET";
  /** Whether friends can peek at the card (read-only). On by default. */
  visibleToFriends: boolean;
  /**
   * User-written text for the center square. `null` means a standard free
   * space (or no free space at all).
   */
  customFreeSpaceLabel: string | null;
  /** Whether the custom center square is hidden from friends; missing means visible. */
  customFreeSpaceHiddenFromFriends?: boolean;
};

/** Maximum length of a square label (and the custom free space text). */
export const LABEL_MAX_LENGTH = 128;

export type SquareDraft = {
  label: string;
  kind: SquareKind;
  goal: number;
  hiddenFromFriends?: boolean;
};

// Success is expressed by `redirect()` throwing, not by a return value — the
// success arm here only ever completes via `void` when a caller doesn't
// redirect (there currently is none, but the type stays honest about it).
export type SaveCardResult = { ok: false; error: string } | void;

/**
 * Validates the custom free space text, shared between the create and update
 * server actions. Returns an error message, or null if the text is valid.
 */
export function validateCustomFreeSpaceLabel(label: unknown): string | null {
  if (typeof label !== "string" || !label.trim()) {
    return "Give your custom free space some text.";
  }
  if (label.trim().length > LABEL_MAX_LENGTH) {
    return "Custom free space text is too long.";
  }
  return null;
}

/**
 * Validates a "hide from friends" flag (a square's, or the custom center's),
 * shared by every action that saves one. Returns an error message, or null if
 * the value is a boolean or omitted.
 */
export function validateSquareVisibility(hidden: unknown): string | null {
  return hidden === undefined || typeof hidden === "boolean" ? null : "Invalid square visibility.";
}

/**
 * Validates a square's kind/goal pairing, shared between the create and
 * update server actions so the rule only has to change in one place.
 * Returns an error message, or null if the pairing is valid.
 */
export function validateSquareKindAndGoal(square: {
  kind: SquareKind;
  goal: number;
}): string | null {
  if (square.kind !== "CHECK" && square.kind !== "COUNTER") {
    return "Invalid square type.";
  }
  if (square.kind === "CHECK" && square.goal !== 1) {
    return "Check squares must have a goal of 1.";
  }
  if (square.kind === "COUNTER" && (!Number.isInteger(square.goal) || square.goal < 2)) {
    return "Counter squares need a goal of at least 2.";
  }
  return null;
}
