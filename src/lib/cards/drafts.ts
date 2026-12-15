import { squareCount } from "@/lib/cards/grid";
import type { DraftFields } from "@/lib/firestore/cards";

/** Shown when a draft action finds the draft gone, e.g. published or deleted in another tab. */
export const STALE_DRAFT_ERROR =
  "This draft was already published or deleted. Head back to your cards.";

/** How many of a draft's squares have a label, out of how many the grid needs. */
export function draftProgress(draft: Pick<DraftFields, "gridSize" | "hasFreeSpace" | "squares">): {
  filled: number;
  total: number;
} {
  const total = squareCount(draft.gridSize, draft.hasFreeSpace);
  const filled = draft.squares.slice(0, total).filter((square) => square.label.trim()).length;
  return { filled, total };
}

/** The first builder step that still needs work when a draft is reopened. */
export function firstDraftStep(
  draft: Pick<DraftFields, "gridSize" | "hasFreeSpace" | "customFreeSpaceLabel" | "squares">,
): 1 | 2 | 3 {
  if (
    draft.hasFreeSpace &&
    draft.customFreeSpaceLabel !== null &&
    !draft.customFreeSpaceLabel.trim()
  ) {
    return 1;
  }
  const { filled, total } = draftProgress(draft);
  return filled < total ? 2 : 3;
}
