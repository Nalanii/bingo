// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { PositionedSquareDraft } from "./positions";
import { LABEL_MAX_LENGTH, type CardSettings, type SquareDraft } from "./types";
import { validateDraft, validateFinishedCard } from "./validate-card";

const settings: CardSettings = {
  name: "  2026 goals  ",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

const draftSquare: SquareDraft = { label: "Run", kind: "CHECK", goal: 1 };

describe("validateDraft", () => {
  it("accepts a name-only draft with no squares", () => {
    const result = validateDraft({ ...settings, name: "Ideas" }, []);
    expect(result).toEqual({
      ok: true,
      fields: {
        name: "Ideas",
        gridSize: 3,
        hasFreeSpace: true,
        layout: "SET",
        visibleToFriends: true,
        customFreeSpaceLabel: null,
        customFreeSpaceHiddenFromFriends: false,
        squares: [],
      },
    });
  });

  it("accepts empty labels and fewer squares than the grid", () => {
    const result = validateDraft(settings, [
      { label: "", kind: "CHECK", goal: 1 },
      { label: "   ", kind: "COUNTER", goal: 3 },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.fields.squares.map((s) => s.label)).toEqual(["", ""]);
  });

  it("trims the name, labels and custom free space text", () => {
    const result = validateDraft({ ...settings, customFreeSpaceLabel: "  Me  " }, [
      { label: "  Run  ", kind: "CHECK", goal: 1 },
    ]);
    expect(result).toMatchObject({
      ok: true,
      fields: { name: "2026 goals", customFreeSpaceLabel: "Me", squares: [{ label: "Run" }] },
    });
  });

  it("keeps an empty custom free space label", () => {
    const result = validateDraft({ ...settings, customFreeSpaceLabel: "" }, []);
    expect(result).toMatchObject({ ok: true, fields: { customFreeSpaceLabel: "" } });
  });

  it("rejects a blank name", () => {
    expect(validateDraft({ ...settings, name: "   " }, [])).toEqual({
      ok: false,
      error: "Give your card a name.",
    });
  });

  it("rejects a name that is too long", () => {
    expect(validateDraft({ ...settings, name: "a".repeat(LABEL_MAX_LENGTH + 1) }, [])).toEqual({
      ok: false,
      error: "Card name is too long.",
    });
  });

  it("keeps squares beyond a shrunken grid, up to the largest grid's capacity", () => {
    const squares = Array.from({ length: 25 }, () => draftSquare);
    const result = validateDraft(settings, squares);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.fields.squares).toHaveLength(25);
  });

  it("rejects more squares than the largest grid holds", () => {
    const squares = Array.from({ length: 26 }, () => draftSquare);
    expect(validateDraft(settings, squares)).toEqual({
      ok: false,
      error: "Too many squares for this grid.",
    });
  });

  it("rejects an invalid square type", () => {
    const bad = { label: "x", kind: "NOPE", goal: 1 } as unknown as SquareDraft;
    expect(validateDraft(settings, [bad])).toEqual({ ok: false, error: "Invalid square type." });
  });

  it("rejects a counter goal below 2", () => {
    expect(validateDraft(settings, [{ label: "x", kind: "COUNTER", goal: 1 }])).toEqual({
      ok: false,
      error: "Counter squares need a goal of at least 2.",
    });
  });

  it("rejects a label that is too long", () => {
    const long = { label: "a".repeat(LABEL_MAX_LENGTH + 1), kind: "CHECK", goal: 1 } as const;
    expect(validateDraft(settings, [long])).toEqual({
      ok: false,
      error: "Square label is too long.",
    });
  });

  it("rejects a non-string label", () => {
    const bad = { label: 5, kind: "CHECK", goal: 1 } as unknown as SquareDraft;
    expect(validateDraft(settings, [bad])).toEqual({ ok: false, error: "Invalid square label." });
  });

  it("rejects a non-object square", () => {
    expect(validateDraft(settings, [null as unknown as SquareDraft])).toEqual({
      ok: false,
      error: "Invalid square label.",
    });
  });

  it("rejects a custom free space without the free space turned on", () => {
    expect(
      validateDraft({ ...settings, hasFreeSpace: false, customFreeSpaceLabel: "" }, []),
    ).toEqual({ ok: false, error: "A custom free space needs the free space turned on." });
  });

  it("rejects a custom free space that is too long", () => {
    const label = "a".repeat(LABEL_MAX_LENGTH + 1);
    expect(validateDraft({ ...settings, customFreeSpaceLabel: label }, [])).toEqual({
      ok: false,
      error: "Custom free space text is too long.",
    });
  });

  it("rejects bad settings values", () => {
    expect(validateDraft({ ...settings, gridSize: 4 as never }, [])).toEqual({
      ok: false,
      error: "Invalid grid size.",
    });
    expect(validateDraft({ ...settings, hasFreeSpace: "yes" as never }, [])).toEqual({
      ok: false,
      error: "Invalid free space.",
    });
    expect(validateDraft({ ...settings, layout: "X" as never }, [])).toEqual({
      ok: false,
      error: "Invalid layout.",
    });
    expect(validateDraft({ ...settings, visibleToFriends: 1 as never }, [])).toEqual({
      ok: false,
      error: "Invalid friend visibility.",
    });
    expect(validateDraft({ ...settings, customFreeSpaceLabel: 3 as never }, [])).toEqual({
      ok: false,
      error: "Invalid custom free space.",
    });
  });
});

describe("validateFinishedCard", () => {
  const squares: PositionedSquareDraft[] = [0, 1, 2, 3, 5, 6, 7, 8].map((position) => ({
    position,
    label: ` Goal ${position} `,
    kind: "CHECK",
    goal: 1,
  }));

  it("builds the squares and the free space", () => {
    const result = validateFinishedCard(settings, squares);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.card).toMatchObject({ name: "2026 goals", gridSize: 3, layout: "SET" });
    expect(result.card.squares).toHaveLength(9);
    expect(result.card.squares[0]).toMatchObject({ id: "sq-0", label: "Goal 0" });
    expect(result.card.squares[8]).toEqual({
      id: "free-space",
      position: 4,
      label: "Free space",
      kind: "CHECK",
      goal: 1,
      isFreeSpace: true,
    });
  });

  it("builds a custom free space", () => {
    const result = validateFinishedCard({ ...settings, customFreeSpaceLabel: " Mine " }, squares);
    expect(result.ok && result.card.squares[8]).toMatchObject({
      label: "Mine",
      isFreeSpace: false,
      isCustomFreeSpace: true,
    });
  });

  it("rejects an empty label", () => {
    const bad = [{ ...squares[0], label: "  " }, ...squares.slice(1)];
    expect(validateFinishedCard(settings, bad)).toEqual({
      ok: false,
      error: "Every square needs a label.",
    });
  });

  it("rejects malformed input instead of throwing", () => {
    expect(validateFinishedCard({ ...settings, name: 5 as never }, squares)).toEqual({
      ok: false,
      error: "Give your card a name.",
    });
    expect(validateFinishedCard(settings, null as never)).toEqual({
      ok: false,
      error: "Square count doesn't match the grid size.",
    });
    const bad = [null as never, ...squares.slice(1)];
    expect(validateFinishedCard(settings, bad)).toEqual({
      ok: false,
      error: "Every square needs a label.",
    });
  });

  it("rejects a non-boolean free space and a non-string label", () => {
    expect(validateFinishedCard({ ...settings, hasFreeSpace: "yes" as never }, squares)).toEqual({
      ok: false,
      error: "Invalid free space.",
    });
    const bad = [{ ...squares[0], label: 5 as never }, ...squares.slice(1)];
    expect(validateFinishedCard(settings, bad)).toEqual({
      ok: false,
      error: "Every square needs a label.",
    });
  });

  it("rejects the wrong square count", () => {
    expect(validateFinishedCard(settings, squares.slice(1))).toEqual({
      ok: false,
      error: "Square count doesn't match the grid size.",
    });
  });

  it("rejects the reserved and duplicate positions", () => {
    const reserved = [{ ...squares[0], position: 4 }, ...squares.slice(1)];
    expect(validateFinishedCard(settings, reserved)).toEqual({
      ok: false,
      error: "Invalid square position.",
    });
    const duplicate = [{ ...squares[0], position: 1 }, ...squares.slice(1)];
    expect(validateFinishedCard(settings, duplicate)).toEqual({
      ok: false,
      error: "Duplicate square position.",
    });
  });
});

describe("square visibility", () => {
  const custom: CardSettings = { ...settings, customFreeSpaceLabel: "Me" };
  const positioned: PositionedSquareDraft[] = [0, 1, 2, 3, 5, 6, 7, 8].map((position) => ({
    position,
    label: `Goal ${position}`,
    kind: "CHECK",
    goal: 1,
    ...(position === 0 && { hiddenFromFriends: true }),
  }));
  const invalid = { ok: false, error: "Invalid square visibility." };

  it("carries flags onto the finished squares, only when true", () => {
    const result = validateFinishedCard({ ...custom, customFreeSpaceHiddenFromFriends: true }, [
      positioned[0],
      { ...positioned[1], hiddenFromFriends: false },
      ...positioned.slice(2),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const built = result.card.squares;
    expect(built[0].hiddenFromFriends).toBe(true);
    expect(built[1]).not.toHaveProperty("hiddenFromFriends");
    expect(built[2]).not.toHaveProperty("hiddenFromFriends");
    expect(built.find((s) => s.isCustomFreeSpace)?.hiddenFromFriends).toBe(true);
  });

  it("adds no flag to a visible custom center", () => {
    const result = validateFinishedCard(custom, positioned);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.card.squares.at(-1)).not.toHaveProperty("hiddenFromFriends");
  });

  it("never hides the standard free space", () => {
    const result = validateFinishedCard(
      { ...settings, customFreeSpaceHiddenFromFriends: true },
      positioned,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.card.squares.at(-1)).not.toHaveProperty("hiddenFromFriends");
  });

  it("carries flags onto draft fields", () => {
    const result = validateDraft({ ...custom, customFreeSpaceHiddenFromFriends: true }, [
      { ...draftSquare, hiddenFromFriends: true },
      { ...draftSquare, hiddenFromFriends: false },
      draftSquare,
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fields.customFreeSpaceHiddenFromFriends).toBe(true);
    expect(result.fields.squares[0].hiddenFromFriends).toBe(true);
    expect(result.fields.squares[1]).not.toHaveProperty("hiddenFromFriends");
    expect(result.fields.squares[2]).not.toHaveProperty("hiddenFromFriends");
  });

  it("drops the draft's custom flag while the custom free space is off", () => {
    const result = validateDraft({ ...settings, customFreeSpaceHiddenFromFriends: true }, []);
    expect(result).toMatchObject({
      ok: true,
      fields: { customFreeSpaceHiddenFromFriends: false },
    });
  });

  it.each([["yes"], [1], [null]])("refuses a square flag of %j", (value) => {
    const hiddenFromFriends = value as never;
    expect(
      validateFinishedCard(settings, [
        { ...positioned[0], hiddenFromFriends },
        ...positioned.slice(1),
      ]),
    ).toEqual(invalid);
    expect(validateDraft(settings, [{ ...draftSquare, hiddenFromFriends }])).toEqual(invalid);
  });

  it.each([["yes"], [1], [null]])("refuses a custom center flag of %j", (value) => {
    const bad = { ...custom, customFreeSpaceHiddenFromFriends: value as never };
    expect(validateFinishedCard(bad, positioned)).toEqual(invalid);
    expect(validateDraft(bad, [])).toEqual(invalid);
  });
});
