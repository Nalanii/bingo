// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/lib/auth", () => ({ getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ createCard: vi.fn() }));

import { getUserCheckingRevocation } from "@/lib/auth";
import { createCard } from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../_builder/positions";
import { LABEL_MAX_LENGTH, type CardSettings } from "../_builder/types";
import { saveCard } from "./actions";

const settings: CardSettings = {
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

// 3x3 grid with the center (4) reserved for the free space.
const squares: PositionedSquareDraft[] = [0, 1, 2, 3, 5, 6, 7, 8].map((position) => ({
  position,
  label: `Goal ${position}`,
  kind: "CHECK",
  goal: 1,
}));

async function save(overrides: Partial<CardSettings>, drafts = squares) {
  return saveCard({ ...settings, ...overrides }, drafts).catch((error: unknown) => {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") return "redirected";
    throw error;
  });
}

function savedCenter() {
  const call = vi.mocked(createCard).mock.calls[0][0];
  return call.squares.find((square) => square.position === 4);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: "user-1" } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  vi.mocked(createCard).mockResolvedValue("card-1" as never);
});

describe("saveCard free space", () => {
  it("saves a standard free space as before", async () => {
    expect(await save({})).toBe("redirected");
    expect(savedCenter()).toEqual({
      id: "free-space",
      position: 4,
      label: "Free space",
      kind: "CHECK",
      goal: 1,
      isFreeSpace: true,
    });
  });

  it("treats a missing custom label as a standard free space", async () => {
    expect(await save({ customFreeSpaceLabel: undefined as unknown as null })).toBe("redirected");
    expect(savedCenter()).toMatchObject({ isFreeSpace: true, label: "Free space" });
  });

  it("saves a custom center square as a regular check square with trimmed text", async () => {
    expect(await save({ customFreeSpaceLabel: "  Run a marathon  " })).toBe("redirected");
    expect(savedCenter()).toEqual({
      id: "free-space",
      position: 4,
      label: "Run a marathon",
      kind: "CHECK",
      goal: 1,
      isFreeSpace: false,
      isCustomFreeSpace: true,
    });
    expect(vi.mocked(createCard).mock.calls[0][0].hasFreeSpace).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["whitespace-only", "   "],
  ])("rejects a %s custom label", async (_name, label) => {
    expect(await save({ customFreeSpaceLabel: label })).toEqual({
      ok: false,
      error: "Give your custom free space some text.",
    });
    expect(createCard).not.toHaveBeenCalled();
  });

  it("rejects an over-long custom label", async () => {
    const result = await save({ customFreeSpaceLabel: "a".repeat(LABEL_MAX_LENGTH + 1) });
    expect(result).toEqual({ ok: false, error: "Custom free space text is too long." });
    expect(createCard).not.toHaveBeenCalled();
  });

  it("accepts a custom label at the length limit", async () => {
    expect(await save({ customFreeSpaceLabel: "a".repeat(LABEL_MAX_LENGTH) })).toBe("redirected");
  });

  it("rejects a non-string custom label", async () => {
    const result = await save({ customFreeSpaceLabel: 5 as unknown as string });
    expect(result).toEqual({ ok: false, error: "Invalid custom free space." });
  });

  it("rejects a custom label when the free space is off", async () => {
    const allSquares: PositionedSquareDraft[] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((position) => ({
      position,
      label: `Goal ${position}`,
      kind: "CHECK",
      goal: 1,
    }));
    const result = await save(
      { hasFreeSpace: false, customFreeSpaceLabel: "Big goal" },
      allSquares,
    );
    expect(result).toEqual({
      ok: false,
      error: "A custom free space needs the free space turned on.",
    });
    expect(createCard).not.toHaveBeenCalled();
  });
});
