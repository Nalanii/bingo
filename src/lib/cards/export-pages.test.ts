import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import type { Completion } from "@/lib/firestore/completions";
import type { FootnoteBlockCandidate } from "./export-footnotes";
import {
  buildExportPages,
  computeExportVersion,
  EXPORT_RENDER_VERSION,
  exportCacheControl,
  exportPageLabel,
  footnoteGridColumns,
  footnoteNumberBySquareId,
  parsePageParam,
  planExport,
  type ExportPage,
} from "./export-pages";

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

function makeCandidate(id: string, count: number): FootnoteBlockCandidate {
  return {
    square: makeSquare({ id, label: `Label ${id}` }),
    completions: Array.from({ length: count }, (_, i) =>
      makeCompletion({ id: `${id}-${i}`, squareId: id, note: `note ${i}` }),
    ),
  };
}

function footnotePages(pages: ExportPage[]) {
  return pages.flatMap((page) => (page.kind === "footnote" ? [page] : []));
}

describe("buildExportPages", () => {
  it("puts the board first and returns only it when there are no candidates", () => {
    expect(buildExportPages([])).toEqual([{ kind: "board" }]);
  });

  it("numbers footnotes in candidate order", () => {
    const pages = footnotePages(buildExportPages([makeCandidate("a", 1), makeCandidate("b", 1)]));

    expect(pages.map((p) => p.number)).toEqual([1, 2]);
    expect(pages.map((p) => p.label)).toEqual(["Label a", "Label b"]);
  });

  it("splits a footnote into the fewest pages of at most 9, spread evenly", () => {
    const pages = buildExportPages([
      makeCandidate("a", 9),
      makeCandidate("b", 10),
      makeCandidate("c", 18),
      makeCandidate("d", 19),
      makeCandidate("e", 20),
      makeCandidate("f", 11),
    ]);
    const byNumber = (n: number) => footnotePages(pages).filter((p) => p.number === n);
    const sizes = (n: number) => byNumber(n).map((p) => p.completions.length);

    expect([1, 2, 3, 4, 5, 6].map((n) => byNumber(n)[0].partCount)).toEqual([1, 2, 2, 3, 3, 2]);
    expect(sizes(1)).toEqual([9]);
    expect(sizes(2)).toEqual([5, 5]);
    expect(sizes(3)).toEqual([9, 9]);
    expect(sizes(4)).toEqual([7, 6, 6]);
    expect(sizes(5)).toEqual([7, 7, 6]);
    expect(sizes(6)).toEqual([6, 5]);
    expect(byNumber(2).map((p) => p.part)).toEqual([1, 2]);
    expect(byNumber(2).every((p) => p.number === 2)).toBe(true);
  });

  it("keeps entry order across the parts of a split footnote", () => {
    const candidate = makeCandidate("a", 20);
    const pages = footnotePages(buildExportPages([candidate]));

    expect(pages.flatMap((p) => p.completions.map((c) => c.id))).toEqual(
      candidate.completions.map((c) => c.id),
    );
  });
});

describe("footnoteNumberBySquareId", () => {
  it("maps each square once even across parts", () => {
    const pages = buildExportPages([makeCandidate("a", 10), makeCandidate("b", 1)]);

    expect(footnoteNumberBySquareId(pages)).toEqual({ a: 1, b: 2 });
  });
});

describe("footnoteGridColumns", () => {
  it("picks 1, 2 or 3 columns by entry count", () => {
    expect(footnoteGridColumns(1)).toBe(1);
    expect(footnoteGridColumns(2)).toBe(2);
    expect(footnoteGridColumns(4)).toBe(2);
    expect(footnoteGridColumns(5)).toBe(3);
    expect(footnoteGridColumns(9)).toBe(3);
  });
});

describe("planExport", () => {
  const card = { name: "My Card", gridSize: 2, squares: [makeSquare({ id: "a", position: 0 })] };
  const completions = [makeCompletion({ id: "c1", squareId: "a", note: "hello" })];

  it("returns only the board when includeNotes is false, even if completions have notes", () => {
    const { pages } = planExport(card, completions, false);

    expect(pages).toEqual([{ kind: "board" }]);
  });

  it("adds footnote pages when includeNotes is true", () => {
    const { pages } = planExport(card, completions, true);

    expect(pages.map((p) => p.kind)).toEqual(["board", "footnote"]);
  });
});

describe("computeExportVersion", () => {
  const card = { name: "My Card", gridSize: 2, squares: [makeSquare({ id: "a" })] };
  const c1 = makeCompletion({ id: "c1", squareId: "a", note: "one" });
  const c2 = makeCompletion({ id: "c2", squareId: "a", note: "two" });

  it("is stable regardless of completion order", () => {
    expect(computeExportVersion(card, [c1, c2])).toBe(computeExportVersion(card, [c2, c1]));
  });

  it("is 12 hex characters", () => {
    expect(computeExportVersion(card, [c1])).toMatch(/^[0-9a-f]{12}$/);
  });

  it("changes when a completion note changes", () => {
    const edited = { ...c1, note: "changed" };

    expect(computeExportVersion(card, [edited, c2])).not.toBe(computeExportVersion(card, [c1, c2]));
  });

  it("changes when the card name changes", () => {
    expect(computeExportVersion({ ...card, name: "Other" }, [c1])).not.toBe(
      computeExportVersion(card, [c1]),
    );
  });

  it("includes the render version in the hashed payload", () => {
    const payload = JSON.stringify({
      renderVersion: EXPORT_RENDER_VERSION,
      name: card.name,
      gridSize: card.gridSize,
      squares: card.squares,
      completions: [c1].map((c) => ({
        id: c.id,
        squareId: c.squareId,
        completedAt: c.completedAt?.toISOString() ?? null,
        note: c.note,
        photoPath: c.photoPath,
      })),
    });
    const expected = createHash("sha1").update(payload).digest("hex").slice(0, 12);

    expect(computeExportVersion(card, [c1])).toBe(expected);
  });
});

describe("exportCacheControl", () => {
  const CACHEABLE = "private, max-age=86400";
  const NO_STORE = "private, no-store";

  it("caches when the client version matches and no photo failed", () => {
    expect(exportCacheControl("abc", "abc", false)).toBe(CACHEABLE);
  });

  it("does not cache when the client version does not match", () => {
    expect(exportCacheControl("old", "abc", false)).toBe(NO_STORE);
  });

  it("does not cache when no client version was sent", () => {
    expect(exportCacheControl(null, "abc", false)).toBe(NO_STORE);
  });

  it("does not cache a degraded render even when versions match", () => {
    expect(exportCacheControl("abc", "abc", true)).toBe(NO_STORE);
  });
});

describe("parsePageParam", () => {
  it("defaults to 0 when absent", () => {
    expect(parsePageParam(null, 3)).toBe(0);
  });

  it("accepts in-range integers", () => {
    expect(parsePageParam("2", 3)).toBe(2);
  });

  it("rejects out-of-range and malformed values", () => {
    expect(parsePageParam("3", 3)).toBeNull();
    expect(parsePageParam("-1", 3)).toBeNull();
    expect(parsePageParam("abc", 3)).toBeNull();
    expect(parsePageParam("1.5", 3)).toBeNull();
  });
});

describe("exportPageLabel", () => {
  const footnote = (part: number): ExportPage => ({
    kind: "footnote",
    number: 2,
    squareId: "a",
    label: "Run a 5k",
    completions: [],
    part,
    partCount: 2,
  });

  it("labels the board", () => {
    expect(exportPageLabel({ kind: "board" })).toBe("Board");
  });

  it("labels a footnote", () => {
    expect(exportPageLabel(footnote(1))).toBe("Note 2: Run a 5k");
  });

  it("marks continuation parts", () => {
    expect(exportPageLabel(footnote(2))).toBe("Note 2: Run a 5k (cont.)");
  });
});
