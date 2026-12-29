// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Card, Square } from "@/lib/firestore/cards";
import { buildCardCopy, type CardCopy } from "./copy";

type Source = Pick<Card, "name" | "gridSize" | "hasFreeSpace" | "squares">;

function square(position: number, label: string, extra: Partial<Square> = {}): Square {
  return {
    id: `sq-${position}`,
    position,
    label,
    kind: "CHECK",
    goal: 1,
    isFreeSpace: false,
    ...extra,
  };
}

const FREE = square(4, "Free space", { id: "free-space", isFreeSpace: true });
const CUSTOM = square(4, "My center", { id: "free-space", isCustomFreeSpace: true });
const LABELS = ["a", "b", "c", "d", "e", "f", "g", "h"];

/** A 3x3 card with `center` in the middle, or nine ordinary squares without one. */
function card(labels: string[] = LABELS, center: Square | null = FREE): Source {
  const positions = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((p) => !center || p !== 4);
  const squares = labels.map((label, i) => square(positions[i], label));
  return {
    name: "Goals",
    gridSize: 3,
    hasFreeSpace: center !== null,
    squares: center ? [...squares, center] : squares,
  };
}

/** Labels of the copy's non-center squares, in grid (or draft entry) order. */
function labelsOf(copy: CardCopy): string[] {
  if (copy.kind === "draft") return copy.fields.squares.map((s) => s.label);
  return copy.fields.squares
    .filter((s) => !s.isFreeSpace && !s.isCustomFreeSpace)
    .sort((a, b) => a.position - b.position)
    .map((s) => s.label);
}

/** Makes the Fisher-Yates shuffle leave every item where it is. */
function keepOrder() {
  vi.spyOn(Math, "random").mockReturnValue(0.999999);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildCardCopy", () => {
  it("keeps the same contents in a different order", () => {
    const copy = buildCardCopy(card());

    expect([...labelsOf(copy)].sort()).toEqual(LABELS);
    expect(labelsOf(copy)).not.toEqual(LABELS);
  });

  it.each([
    ["distinct", LABELS],
    ["partly duplicated", ["a", "a", "a", "a", "a", "a", "a", "b"]],
  ])("changes the order of %s labels when the shuffle returns the original", (_name, labels) => {
    keepOrder();

    const result = labelsOf(buildCardCopy(card(labels)));

    expect(result).not.toEqual(labels);
    expect([...result].sort()).toEqual([...labels].sort());
  });

  it("treats a different goal as a different order", () => {
    keepOrder();
    const source = card(Array(8).fill("run"));
    source.squares[0] = square(0, "run", { kind: "COUNTER", goal: 5 });

    const copy = buildCardCopy(source);
    if (copy.kind !== "card") throw new Error("expected a card");

    expect(copy.fields.squares.find((s) => s.position === 0)?.goal).toBe(1);
    expect(copy.fields.squares.filter((s) => s.goal === 5)).toHaveLength(1);
  });

  it("finishes when every square is identical", () => {
    const labels = Array(8).fill("same");

    expect(labelsOf(buildCardCopy(card(labels)))).toEqual(labels);
  });

  it("numbers ids by position and keeps the free space in the center", () => {
    const copy = buildCardCopy(card());
    if (copy.kind !== "card") throw new Error("expected a card");

    const { squares } = copy.fields;
    expect(squares.slice(0, 8).map((s) => [s.id, s.position])).toEqual(
      [0, 1, 2, 3, 5, 6, 7, 8].map((position, i) => [`sq-${i}`, position]),
    );
    expect(squares[8]).toEqual(FREE);
    expect(copy.fields).toMatchObject({
      name: "Goals",
      gridSize: 3,
      hasFreeSpace: true,
      layout: "RANDOM",
      visibleToFriends: true,
    });
  });

  it("keeps a custom free space in the center", () => {
    const copy = buildCardCopy(card(LABELS, CUSTOM));
    if (copy.kind !== "card") throw new Error("expected a card");

    expect(copy.fields.squares.at(-1)).toEqual(CUSTOM);
  });

  it("shuffles all squares when there is no free space", () => {
    const labels = [...LABELS, "i"];
    const copy = buildCardCopy(card(labels, null));
    if (copy.kind !== "card") throw new Error("expected a card");

    expect(copy.fields.squares.map((s) => s.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...labelsOf(copy)].sort()).toEqual(labels);
  });

  it("keeps counter goals with their labels", () => {
    const source = card();
    source.squares[2] = square(2, "c", { kind: "COUNTER", goal: 7 });

    const copy = buildCardCopy(source);
    if (copy.kind !== "card") throw new Error("expected a card");

    expect(copy.fields.squares.find((s) => s.label === "c")).toMatchObject({
      kind: "COUNTER",
      goal: 7,
    });
  });

  it("shuffles each call independently", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const first = labelsOf(buildCardCopy(card()));
    random.mockReturnValue(0.5);
    const second = labelsOf(buildCardCopy(card()));

    expect(first).not.toEqual(second);
  });

  it("makes a draft with a blank square for a hidden one, never reading its label", () => {
    const source = card();
    source.squares[1] = square(1, "top secret", {
      kind: "COUNTER",
      goal: 3,
      hiddenFromFriends: true,
    });

    const copy = buildCardCopy(source);
    if (copy.kind !== "draft") throw new Error("expected a draft");

    expect(JSON.stringify(copy)).not.toContain("top secret");
    expect(copy.fields.squares).toHaveLength(8);
    expect(copy.fields.squares.filter((s) => s.label === "")).toEqual([
      { label: "", kind: "CHECK", goal: 1 },
    ]);
    expect(copy.fields.squares.every((s) => !("position" in s))).toBe(true);
    expect(copy.fields).toMatchObject({
      name: "Goals",
      gridSize: 3,
      hasFreeSpace: true,
      layout: "RANDOM",
      visibleToFriends: true,
      customFreeSpaceLabel: null,
      customFreeSpaceHiddenFromFriends: false,
    });
  });

  it("carries a visible custom center into a draft", () => {
    const source = card(LABELS, CUSTOM);
    source.squares[0] = square(0, "a", { hiddenFromFriends: true });

    const copy = buildCardCopy(source);
    if (copy.kind !== "draft") throw new Error("expected a draft");

    expect(copy.fields.customFreeSpaceLabel).toBe("My center");
  });

  it("blanks a hidden custom center", () => {
    const copy = buildCardCopy(card(LABELS, { ...CUSTOM, hiddenFromFriends: true }));
    if (copy.kind !== "draft") throw new Error("expected a draft");

    expect(copy.fields.customFreeSpaceLabel).toBe("");
    expect(copy.fields.customFreeSpaceHiddenFromFriends).toBe(false);
    expect(JSON.stringify(copy)).not.toContain("My center");
  });

  it("never carries over hidden or redacted flags", () => {
    const hidden = card();
    hidden.squares[0] = square(0, "", { hiddenFromFriends: true, isRedacted: true });
    const stray = card();
    stray.squares[0] = square(0, "a", { isRedacted: true });

    for (const source of [hidden, stray]) {
      const json = JSON.stringify(buildCardCopy(source));
      expect(json).not.toContain('"hiddenFromFriends"');
      expect(json).not.toContain('"isRedacted"');
    }
  });

  it("leaves the source untouched", () => {
    const source = card();
    source.squares.reverse();
    const before = structuredClone(source);

    buildCardCopy(source);

    expect(source).toEqual(before);
  });
});
