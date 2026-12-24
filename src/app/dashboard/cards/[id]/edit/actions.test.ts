// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
// The real access checks run against these mocks, so archived and draft
// handling is exercised end to end rather than stubbed.
vi.mock("@/lib/auth", () => ({ getUser: vi.fn(), getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({
  archiveCard: vi.fn(),
  deleteCard: vi.fn(),
  getCard: vi.fn(),
  getDraft: vi.fn(),
  updateCard: vi.fn(),
}));

import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import {
  archiveCard as archiveCardDoc,
  deleteCard as deleteCardDoc,
  getCard,
  updateCard as updateCardDoc,
  type Card,
  type Square,
} from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../../_builder/positions";
import { LABEL_MAX_LENGTH, type CardSettings } from "../../_builder/types";
import { archiveCard, deleteCard, updateCard } from "./actions";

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
    archivedAt: null,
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
  id: square.id,
  position: square.position,
  label: `${square.label} edited`,
  kind: "CHECK",
  goal: 1,
}));

/** Resolves to "redirected" when the action redirects, otherwise to its result. */
function settle<T>(action: Promise<T>): Promise<T | "redirected"> {
  return action.catch((error: unknown) => {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") return "redirected" as const;
    throw error;
  });
}

async function update(overrides: Partial<CardSettings>, squares = drafts) {
  return settle(updateCard(CARD_ID, { ...settings, ...overrides }, squares));
}

function savedSquares(): Square[] {
  return vi.mocked(updateCardDoc).mock.calls[0][1].squares as Square[];
}

function useCard(card: Card) {
  vi.mocked(getCard).mockResolvedValue(card);
}

const ARCHIVED_AT = new Date("2026-12-01T00:00:00.000Z");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: "user-1" } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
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

describe("updateCard on an archived card", () => {
  it("refuses the edit without writing", async () => {
    useCard({ ...makeCard(standardFree), archivedAt: ARCHIVED_AT });

    expect(await update({ name: "New name" })).toEqual({
      ok: false,
      error: "This card is archived.",
    });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });
});

describe("deleteCard", () => {
  it("deletes an archived card", async () => {
    useCard({ ...makeCard(standardFree), archivedAt: ARCHIVED_AT });

    expect(await settle(deleteCard(CARD_ID))).toBe("redirected");
    expect(deleteCardDoc).toHaveBeenCalledWith(CARD_ID);
  });
});

describe("archiveCard", () => {
  it("archives an active card and redirects to the dashboard with an archived notice", async () => {
    useCard(makeCard(standardFree));

    expect(await settle(archiveCard(CARD_ID))).toBe("redirected");
    expect(archiveCardDoc).toHaveBeenCalledWith(CARD_ID, "user-1");
    expect(redirect).toHaveBeenCalledWith("/dashboard?archived=1");
  });

  it("refuses a draft", async () => {
    useCard({ ...makeCard(standardFree), status: "DRAFT" });

    expect(await settle(archiveCard(CARD_ID))).toEqual({
      ok: false,
      error: "This card is still a draft.",
    });
    expect(archiveCardDoc).not.toHaveBeenCalled();
  });

  it("refuses an already archived card", async () => {
    useCard({ ...makeCard(standardFree), archivedAt: ARCHIVED_AT });

    expect(await settle(archiveCard(CARD_ID))).toEqual({
      ok: false,
      error: "This card is archived.",
    });
    expect(archiveCardDoc).not.toHaveBeenCalled();
  });

  it("refuses another user's card", async () => {
    useCard({ ...makeCard(standardFree), ownerId: "someone-else" });

    expect(await settle(archiveCard(CARD_ID))).toEqual({ ok: false, error: "Card not found." });
    expect(archiveCardDoc).not.toHaveBeenCalled();
  });

  it("returns a friendly error when the write fails", async () => {
    useCard(makeCard(standardFree));
    vi.mocked(archiveCardDoc).mockRejectedValue(new Error("firestore down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await settle(archiveCard(CARD_ID))).toEqual({
      ok: false,
      error: "Something went wrong archiving your card. Try again.",
    });
  });
});

describe("updateCard square visibility", () => {
  const hiddenCenter: Square = { ...customCenter, hiddenFromFriends: true };
  const hiddenDrafts = [{ ...drafts[0], hiddenFromFriends: true }, ...drafts.slice(1)];

  it("saves flags from the submitted squares and settings", async () => {
    useCard(makeCard(customCenter));

    const overrides = {
      customFreeSpaceLabel: "Climb",
      customFreeSpaceHiddenFromFriends: true,
    };
    expect(await update(overrides, hiddenDrafts)).toBe("redirected");

    const saved = savedSquares();
    expect(saved[0].hiddenFromFriends).toBe(true);
    expect(saved[1]).not.toHaveProperty("hiddenFromFriends");
    expect(saved.find((s) => s.isCustomFreeSpace)?.hiddenFromFriends).toBe(true);
  });

  it.each([
    ["omitted", undefined],
    ["false", false],
  ])("unhides regular and custom squares when the flag is %s", async (_name, flag) => {
    const card = makeCard(hiddenCenter);
    card.squares = card.squares.map((square) => ({ ...square, hiddenFromFriends: true }));
    useCard(card);

    const squares = drafts.map((draft) => ({ ...draft, hiddenFromFriends: flag }));
    const overrides = {
      customFreeSpaceLabel: "Climb",
      customFreeSpaceHiddenFromFriends: flag,
    };
    expect(await update(overrides, squares)).toBe("redirected");

    for (const square of savedSquares()) {
      expect(square).not.toHaveProperty("hiddenFromFriends");
    }
  });

  it.each([
    ["square", { customFreeSpaceLabel: "Climb" }, "yes"],
    [
      "custom center",
      { customFreeSpaceLabel: "Climb", customFreeSpaceHiddenFromFriends: 1 },
      false,
    ],
  ])("refuses an invalid %s flag", async (_name, overrides, flag) => {
    useCard(makeCard(customCenter));

    const squares = [{ ...drafts[0], hiddenFromFriends: flag as never }, ...drafts.slice(1)];
    expect(await update(overrides as Partial<CardSettings>, squares)).toEqual({
      ok: false,
      error: "Invalid square visibility.",
    });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });
});

describe("updateCard square ids", () => {
  beforeEach(() => useCard(makeCard(customCenter)));

  const overrides = { customFreeSpaceLabel: "Run a marathon" };

  it("keeps each id with its content when positions change", async () => {
    // Completions are keyed by id, so a hidden square's must not end up on a visible one.
    const swapped = [
      { ...drafts[0], position: drafts[1].position, hiddenFromFriends: true },
      { ...drafts[1], position: drafts[0].position },
      ...drafts.slice(2),
    ];
    expect(await update({ ...overrides, layout: "RANDOM" }, swapped)).toBe("redirected");

    const saved = savedSquares();
    expect(saved.find((square) => square.id === "sq-0")).toStrictEqual({
      id: "sq-0",
      position: 1,
      label: "Goal 0 edited",
      kind: "CHECK",
      goal: 1,
      isFreeSpace: false,
      hiddenFromFriends: true,
    });
    expect(saved.find((square) => square.id === "sq-1")).toStrictEqual({
      id: "sq-1",
      position: 0,
      label: "Goal 1 edited",
      kind: "CHECK",
      goal: 1,
      isFreeSpace: false,
    });
  });

  it.each([
    ["missing", undefined, customCenter],
    ["unknown", "sq-99", customCenter],
    ["duplicate", "sq-1", customCenter],
    ["custom center", "free-space", customCenter],
    ["free space", "free-space", standardFree],
  ])("refuses a %s id", async (_name, id, center) => {
    useCard(makeCard(center));
    const squares = [{ ...drafts[0], id }, ...drafts.slice(1)];
    expect(await update(center === customCenter ? overrides : {}, squares)).toEqual({
      ok: false,
      error: "Square layout doesn't match this card.",
    });
    expect(updateCardDoc).not.toHaveBeenCalled();
  });
});
