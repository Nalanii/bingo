// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/lib/cards/access", () => ({ getOwnedCard: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ updateCard: vi.fn(), deleteCard: vi.fn() }));

import { getOwnedCard } from "@/lib/cards/access";
import { updateCard as updateCardDoc, type Card, type Square } from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../../_builder/positions";
import { LABEL_MAX_LENGTH, type CardSettings } from "../../_builder/types";
import { updateCard } from "./actions";

const CARD_ID = "card-1";

const regularSquares: Square[] = [0, 1, 2, 3, 5, 6, 7, 8].map((position) => ({
  id: `sq-${position}`,
  position,
  label: `Goal ${position}`,
  kind: "CHECK",
  goal: 1,
  isFreeSpace: false,
}));

const standardFree: Square = {
  id: "free-space",
  position: 4,
  label: "Free space",
  kind: "CHECK",
  goal: 1,
  isFreeSpace: true,
};

const customCenter: Square = {
  id: "free-space",
  position: 4,
  label: "Run a marathon",
  kind: "CHECK",
  goal: 1,
  isFreeSpace: false,
  isCustomFreeSpace: true,
};

function makeCard(center: Square): Card {
  return {
    id: CARD_ID,
    ownerId: "user-1",
    status: "ACTIVE",
    name: "2026 goals",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
    visibleToFriends: true,
    squares: [...regularSquares, center],
  };
}

const settings: CardSettings = {
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

const drafts: PositionedSquareDraft[] = regularSquares.map((square) => ({
  position: square.position,
  label: `${square.label} edited`,
  kind: "CHECK",
  goal: 1,
}));

async function update(overrides: Partial<CardSettings>, squares = drafts) {
  return updateCard(CARD_ID, { ...settings, ...overrides }, squares).catch((error: unknown) => {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") return "redirected";
    throw error;
  });
}

function savedSquares(): Square[] {
  return vi.mocked(updateCardDoc).mock.calls[0][1].squares as Square[];
}

function useCard(card: Card) {
  vi.mocked(getOwnedCard).mockResolvedValue({ ok: true, card } as Awaited<
    ReturnType<typeof getOwnedCard>
  >);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(updateCardDoc).mockResolvedValue(undefined as never);
});

describe("updateCard with a custom center square", () => {
  beforeEach(() => useCard(makeCard(customCenter)));

  it("relabels the center, keeping its id, position, and kind", async () => {
    expect(await update({ customFreeSpaceLabel: "  Climb Everest  " })).toBe("redirected");
    const center = savedSquares().find((square) => square.isCustomFreeSpace);
    expect(center).toEqual({ ...customCenter, label: "Climb Everest" });
    expect(savedSquares()).toHaveLength(9);
    expect(savedSquares().filter((square) => square.position === 4)).toHaveLength(1);
  });

  it("validates regular squares against the non-center positions only", async () => {
    const result = await update({ customFreeSpaceLabel: "Climb Everest" }, drafts.slice(0, 7));
    expect(result).toEqual({ ok: false, error: "Square layout doesn't match this card." });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });

  it("rejects a draft square positioned at the center", async () => {
    const withCenter = [...drafts.slice(0, 7), { ...drafts[7], position: 4 }];
    const result = await update({ customFreeSpaceLabel: "Climb Everest" }, withCenter);
    expect(result).toEqual({ ok: false, error: "Square layout doesn't match this card." });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", ""],
    ["whitespace-only", "   "],
    ["missing", null],
  ])("rejects a %s label", async (_name, label) => {
    expect(await update({ customFreeSpaceLabel: label })).toEqual({
      ok: false,
      error: "Give your custom free space some text.",
    });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });

  it("rejects an over-long label", async () => {
    const result = await update({ customFreeSpaceLabel: "a".repeat(LABEL_MAX_LENGTH + 1) });
    expect(result).toEqual({ ok: false, error: "Custom free space text is too long." });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });
});

describe("updateCard with a standard free space", () => {
  beforeEach(() => useCard(makeCard(standardFree)));

  it("carries the free space over unchanged", async () => {
    expect(await update({})).toBe("redirected");
    expect(savedSquares().find((square) => square.isFreeSpace)).toEqual(standardFree);
    expect(savedSquares()).toHaveLength(9);
  });

  it("rejects a custom label", async () => {
    expect(await update({ customFreeSpaceLabel: "Sneaky" })).toEqual({
      ok: false,
      error: "Free space can't be changed after a card is created.",
    });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });
});
