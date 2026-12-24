// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));
vi.mock("@/lib/auth", () => ({ getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/cards/access", () => ({ getOwnedDraft: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({
  DraftNotFoundError: class DraftNotFoundError extends Error {},
  createDraft: vi.fn(),
  updateDraft: vi.fn(),
  publishDraft: vi.fn(),
  deleteCard: vi.fn(),
}));

import { getUserCheckingRevocation } from "@/lib/auth";
import { getOwnedDraft } from "@/lib/cards/access";
import {
  createDraft,
  deleteCard,
  DraftNotFoundError,
  publishDraft as publishDraftDoc,
  updateDraft,
  type DraftCard,
} from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../_builder/positions";
import type { CardSettings } from "../_builder/types";
import { deleteDraft, publishDraft, saveDraft } from "./actions";

const STALE_ERROR = "This draft was already published or deleted. Head back to your cards.";

const settings: CardSettings = {
  name: "Ideas",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

const draft: DraftCard = {
  id: "draft-1",
  ownerId: "user-1",
  name: "Ideas",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
  squares: [],
};

const positioned: PositionedSquareDraft[] = [0, 1, 2, 3, 5, 6, 7, 8].map((position) => ({
  position,
  label: `Goal ${position}`,
  kind: "CHECK",
  goal: 1,
}));

async function redirectedTo(promise: Promise<unknown>) {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("NEXT_REDIRECT:")) {
      return error.message.slice("NEXT_REDIRECT:".length);
    }
    throw error;
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: "user-1" } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  vi.mocked(getOwnedDraft).mockResolvedValue({ ok: true, draft });
  vi.mocked(createDraft).mockResolvedValue("draft-new");
});

describe("saveDraft", () => {
  it("creates a draft with only a name and no squares", async () => {
    expect(await redirectedTo(saveDraft(null, settings, []))).toBe("/dashboard?draftSaved=1");
    expect(createDraft).toHaveBeenCalledWith("user-1", {
      name: "Ideas",
      gridSize: 3,
      hasFreeSpace: true,
      layout: "SET",
      visibleToFriends: true,
      customFreeSpaceLabel: null,
      customFreeSpaceHiddenFromFriends: false,
      squares: [],
    });
    expect(getOwnedDraft).not.toHaveBeenCalled();
  });

  it("updates an owned draft", async () => {
    const squares = [{ label: " Run ", kind: "CHECK" as const, goal: 1 }];
    expect(await redirectedTo(saveDraft("draft-1", settings, squares))).toBe(
      "/dashboard?draftSaved=1",
    );
    expect(updateDraft).toHaveBeenCalledWith(
      "draft-1",
      "user-1",
      expect.objectContaining({ squares: [{ label: "Run", kind: "CHECK", goal: 1 }] }),
    );
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("reports a draft that was published or deleted mid-save as stale", async () => {
    vi.mocked(updateDraft).mockRejectedValue(new DraftNotFoundError());
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await saveDraft("draft-1", settings, [])).toEqual({ ok: false, error: STALE_ERROR });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("refuses a draft the user doesn't own without writing", async () => {
    vi.mocked(getOwnedDraft).mockResolvedValue({ ok: false, error: STALE_ERROR });
    expect(await saveDraft("card-9", settings, [])).toEqual({
      ok: false,
      error: STALE_ERROR,
    });
    expect(updateDraft).not.toHaveBeenCalled();
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("refuses a signed-out user", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);
    expect(await saveDraft(null, settings, [])).toEqual({
      ok: false,
      error: "You need to sign in to save a draft.",
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("returns validation errors without writing", async () => {
    expect(await saveDraft(null, { ...settings, name: "  " }, [])).toEqual({
      ok: false,
      error: "Give your card a name.",
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("reports a write failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createDraft).mockRejectedValue(new Error("boom"));
    expect(await saveDraft(null, settings, [])).toEqual({
      ok: false,
      error: "Something went wrong saving your draft. Try again.",
    });
    expect(spy).toHaveBeenCalledWith("saveDraft: failed to save draft", expect.any(Error));
    spy.mockRestore();
  });
});

describe("publishDraft", () => {
  it("refuses an empty label without writing", async () => {
    const bad = [{ ...positioned[0], label: " " }, ...positioned.slice(1)];
    expect(await publishDraft("draft-1", settings, bad)).toEqual({
      ok: false,
      error: "Every square needs a label.",
    });
    expect(publishDraftDoc).not.toHaveBeenCalled();
  });

  it("refuses the wrong square count", async () => {
    expect(await publishDraft("draft-1", settings, positioned.slice(1))).toEqual({
      ok: false,
      error: "Square count doesn't match the grid size.",
    });
    expect(publishDraftDoc).not.toHaveBeenCalled();
  });

  it("publishes valid input with positions as given", async () => {
    expect(await redirectedTo(publishDraft("draft-1", settings, positioned))).toBe("/dashboard");
    const [id, ownerId, input] = vi.mocked(publishDraftDoc).mock.calls[0];
    expect(id).toBe("draft-1");
    expect(ownerId).toBe("user-1");
    expect(input.squares.map((s) => s.position)).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 4]);
    expect(input).toMatchObject({ name: "Ideas", gridSize: 3, layout: "SET" });
  });

  it("refuses a non-draft", async () => {
    vi.mocked(getOwnedDraft).mockResolvedValue({ ok: false, error: STALE_ERROR });
    expect(await publishDraft("card-9", settings, positioned)).toEqual({
      ok: false,
      error: STALE_ERROR,
    });
    expect(publishDraftDoc).not.toHaveBeenCalled();
  });

  it("reports a draft that was published or deleted mid-publish as stale", async () => {
    vi.mocked(publishDraftDoc).mockRejectedValue(new DraftNotFoundError());
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await publishDraft("draft-1", settings, positioned)).toEqual({
      ok: false,
      error: STALE_ERROR,
    });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("reports a write failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(publishDraftDoc).mockRejectedValue(new Error("boom"));
    expect(await publishDraft("draft-1", settings, positioned)).toEqual({
      ok: false,
      error: "Something went wrong publishing your card. Try again.",
    });
    expect(spy).toHaveBeenCalledWith("publishDraft: failed to publish draft", expect.any(Error));
    spy.mockRestore();
  });
});

describe("deleteDraft", () => {
  it("deletes an owned draft", async () => {
    expect(await redirectedTo(deleteDraft("draft-1"))).toBe("/dashboard");
    expect(deleteCard).toHaveBeenCalledWith("draft-1");
  });

  it("refuses a draft the user doesn't own", async () => {
    vi.mocked(getOwnedDraft).mockResolvedValue({ ok: false, error: STALE_ERROR });
    expect(await deleteDraft("draft-9")).toEqual({ ok: false, error: STALE_ERROR });
    expect(deleteCard).not.toHaveBeenCalled();
  });

  it("reports a delete failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(deleteCard).mockRejectedValue(new Error("boom"));
    expect(await deleteDraft("draft-1")).toEqual({
      ok: false,
      error: "Something went wrong deleting your draft. Try again.",
    });
    spy.mockRestore();
  });
});
