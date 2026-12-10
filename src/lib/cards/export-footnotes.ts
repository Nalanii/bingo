import { compareCompletionsOldestFirst } from "@/lib/completion-order";
import type { Square } from "@/lib/firestore/cards";
import type { Completion } from "@/lib/firestore/completions";

/**
 * Pure logic backing the export's footnote ("Notes") pages (GitHub issue
 * #64): which squares get a numbered footnote, and which of their
 * completions qualify. Kept free of satori/JSX and Firebase so it's
 * unit-testable without mocking either. Paging and layout live in
 * export-pages.ts — see
 * docs/superpowers/specs/2026-12-02-export-image-square-pages-design.md.
 */

/** Notes are capped at 280 chars (see MAX_NOTE_LENGTH in completion-notes.ts); footnote entries truncate further, to keep every entry's height predictable regardless of how long the original note is. */
export const NOTE_TRUNCATE_LENGTH = 150;

/** A square with at least one completion that has a note and/or a photo, paired with just those qualifying completions (oldest first). */
export interface FootnoteBlockCandidate {
  square: Square;
  completions: Completion[];
}

/**
 * Finds every square (in board reading order) with at least one completion
 * that has a note and/or a photo, and pairs it with just those qualifying
 * completions, sorted oldest first (matching the completion-history
 * modal's own ordering). `slots` is the board's position-ordered square
 * list (including `undefined` gaps); `completionsBySquareId` need not be
 * pre-filtered or pre-sorted.
 */
export function getFootnoteBlockCandidates(
  slots: (Square | undefined)[],
  completionsBySquareId: Record<string, Completion[]>,
): FootnoteBlockCandidate[] {
  const candidates: FootnoteBlockCandidate[] = [];
  for (const square of slots) {
    if (!square) continue;
    const all = completionsBySquareId[square.id] ?? [];
    const qualifying = all
      .filter((completion) => completion.note || completion.photoPath)
      .sort(compareCompletionsOldestFirst);
    if (qualifying.length > 0) {
      candidates.push({ square, completions: qualifying });
    }
  }
  return candidates;
}

/** Truncates a note to `maxLength` characters, appending "…" if it was cut. */
export function truncateNote(note: string, maxLength = NOTE_TRUNCATE_LENGTH): string {
  if (note.length <= maxLength) return note;
  return `${note.slice(0, maxLength).trimEnd()}…`;
}
