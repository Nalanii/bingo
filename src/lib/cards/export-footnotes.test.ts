import { describe, expect, it } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import type { Completion } from "@/lib/firestore/completions";
import { NOTE_TRUNCATE_LENGTH, getFootnoteBlockCandidates, truncateNote } from "./export-footnotes";

function makeSquare(overrides: Partial<Square> = {}): Square {
  return {
    id: "square-1",
    position: 0,
    label: "Make 10 Junk Journaling Spreads",
    kind: "COUNTER",
    goal: 10,
    isFreeSpace: false,
    ...overrides,
  };
}

function makeCompletion(overrides: Partial<Completion> = {}): Completion {
  return {
    id: "completion-1",
    squareId: "square-1",
    completedAt: new Date("2026-01-01"),
    ...overrides,
  };
}

describe("getFootnoteBlockCandidates", () => {
  it("includes a square if ANY of its completions has a note or photo, not just the latest", () => {
    const square = makeSquare({ id: "a" });
    const older = makeCompletion({
      id: "c1",
      squareId: "a",
      completedAt: new Date("2026-07-06"),
      note: "test",
    });
    const latest = makeCompletion({ id: "c2", squareId: "a", completedAt: new Date("2026-07-24") });

    const candidates = getFootnoteBlockCandidates([square], { a: [latest, older] });

    expect(candidates).toHaveLength(1);
    expect(candidates[0].completions.map((c) => c.id)).toEqual(["c1"]);
  });

  it("sorts a square's qualifying completions oldest first regardless of input order", () => {
    const square = makeSquare({ id: "a" });
    const newer = makeCompletion({
      id: "newer",
      squareId: "a",
      completedAt: new Date("2026-06-01"),
      note: "second",
    });
    const older = makeCompletion({
      id: "older",
      squareId: "a",
      completedAt: new Date("2026-01-01"),
      note: "first",
    });

    const candidates = getFootnoteBlockCandidates([square], { a: [newer, older] });

    expect(candidates[0].completions.map((c) => c.id)).toEqual(["older", "newer"]);
  });

  it("orders undated completions among dated ones by loggedAt, oldest first", () => {
    const square = makeSquare({ id: "a" });
    const datedOld = makeCompletion({
      id: "dated-old",
      squareId: "a",
      completedAt: new Date("2026-01-01"),
      note: "one",
    });
    const undated = makeCompletion({
      id: "undated",
      squareId: "a",
      completedAt: null,
      loggedAt: new Date("2026-03-01"),
      note: "two",
    });
    const datedNew = makeCompletion({
      id: "dated-new",
      squareId: "a",
      completedAt: new Date("2026-06-01"),
      note: "three",
    });

    const candidates = getFootnoteBlockCandidates([square], { a: [datedNew, undated, datedOld] });

    expect(candidates[0].completions.map((c) => c.id)).toEqual([
      "dated-old",
      "undated",
      "dated-new",
    ]);
  });

  it("skips squares with no qualifying completions and preserves board order", () => {
    const withNote = makeSquare({ id: "a", position: 0 });
    const withNeither = makeSquare({ id: "b", position: 1 });
    const withPhoto = makeSquare({ id: "c", position: 2 });

    const candidates = getFootnoteBlockCandidates([withNote, withNeither, withPhoto], {
      a: [makeCompletion({ squareId: "a", note: "hi" })],
      b: [makeCompletion({ squareId: "b" })],
      c: [makeCompletion({ squareId: "c", photoPath: "path.png" })],
    });

    expect(candidates.map((c) => c.square.id)).toEqual(["a", "c"]);
  });

  it("skips empty board slots and squares with no completions at all", () => {
    const square = makeSquare({ id: "a" });

    const candidates = getFootnoteBlockCandidates([undefined, square], {});

    expect(candidates).toEqual([]);
  });
});

describe("truncateNote", () => {
  it("returns short notes unchanged", () => {
    expect(truncateNote("Short note")).toBe("Short note");
  });

  it("truncates long notes with an ellipsis at the max length", () => {
    const longNote = "a".repeat(NOTE_TRUNCATE_LENGTH + 20);

    expect(truncateNote(longNote)).toBe(`${"a".repeat(NOTE_TRUNCATE_LENGTH)}…`);
  });
});
