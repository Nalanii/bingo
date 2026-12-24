// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getUser: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ getCard: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn() }));
vi.mock("@/lib/firestore/completions", () => ({ getCompletionsForSquare: vi.fn() }));
vi.mock("@/lib/firebase/storage", () => ({ getCompletionPhotoSignedUrl: vi.fn() }));

import { getUser } from "@/lib/auth";
import { getCard, type Card } from "@/lib/firestore/cards";
import { getCompletionsForSquare } from "@/lib/firestore/completions";
import { areFriends } from "@/lib/firestore/friends";
import { getCompletionPhotoSignedUrl } from "@/lib/firebase/storage";
import { getFriendSquareCompletionHistory } from "./actions";

const OWNER = "owner-1";
const VIEWER = "viewer-1";

const card: Card = {
  id: "card-1",
  ownerId: OWNER,
  status: "ACTIVE",
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: false,
  layout: "SET",
  squares: [
    { id: "sq-1", position: 0, label: "Run a 5k", kind: "CHECK", goal: 1, isFreeSpace: false },
  ],
  visibleToFriends: true,
  archivedAt: null,
};

const NOT_FOUND = { ok: false, error: "Card not found." };

describe("getFriendSquareCompletionHistory", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getUser).mockResolvedValue({ uid: VIEWER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getCard).mockResolvedValue(card);
    vi.mocked(areFriends).mockResolvedValue(true);
    vi.mocked(getCompletionsForSquare).mockResolvedValue([
      {
        id: "c-1",
        squareId: "sq-1",
        completedAt: new Date("2026-03-04T12:00:00.000Z"),
        note: "Felt great",
        photoPath: "photos/c-1.jpg",
      },
      { id: "c-2", squareId: "sq-1", completedAt: new Date("2026-03-05T12:00:00.000Z") },
    ]);
    vi.mocked(getCompletionPhotoSignedUrl).mockResolvedValue("https://signed.example/c-1.jpg");
  });

  it("returns a friend's history with signed photo URLs and notes", async () => {
    const result = await getFriendSquareCompletionHistory(OWNER, card.id, "sq-1");

    expect(result).toEqual({
      ok: true,
      entries: [
        {
          id: "c-1",
          completedAt: "2026-03-04T12:00:00.000Z",
          note: "Felt great",
          photoUrl: "https://signed.example/c-1.jpg",
        },
        {
          id: "c-2",
          completedAt: "2026-03-05T12:00:00.000Z",
          note: undefined,
          photoUrl: undefined,
        },
      ],
    });
    expect(getCompletionsForSquare).toHaveBeenCalledWith(card.id, "sq-1");
    expect(getCompletionPhotoSignedUrl).toHaveBeenCalledTimes(1);
    expect(getCompletionPhotoSignedUrl).toHaveBeenCalledWith("photos/c-1.jpg");
  });

  it.each([
    ["signed out", () => vi.mocked(getUser).mockResolvedValue(null)],
    ["not a friend", () => vi.mocked(areFriends).mockResolvedValue(false)],
    [
      "card not the given friend's",
      () => vi.mocked(getCard).mockResolvedValue({ ...card, ownerId: "someone-else" }),
    ],
    ["card missing", () => vi.mocked(getCard).mockResolvedValue(null)],
    [
      "visibility off",
      () => vi.mocked(getCard).mockResolvedValue({ ...card, visibleToFriends: false }),
    ],
  ])("returns a generic error and reads nothing when %s", async (_name, arrange) => {
    arrange();

    await expect(getFriendSquareCompletionHistory(OWNER, card.id, "sq-1")).resolves.toEqual(
      NOT_FOUND,
    );
    expect(getCompletionsForSquare).not.toHaveBeenCalled();
    expect(getCompletionPhotoSignedUrl).not.toHaveBeenCalled();
  });

  it("returns an error for a square that isn't on the card", async () => {
    await expect(getFriendSquareCompletionHistory(OWNER, card.id, "nope")).resolves.toEqual({
      ok: false,
      error: "Square not found.",
    });
    expect(getCompletionsForSquare).not.toHaveBeenCalled();
  });

  it("returns a generic error and logs when the read throws", async () => {
    vi.mocked(getCompletionsForSquare).mockRejectedValue(new Error("boom"));

    await expect(getFriendSquareCompletionHistory(OWNER, card.id, "sq-1")).resolves.toEqual({
      ok: false,
      error: "Something went wrong. Try again.",
    });
    expect(console.error).toHaveBeenCalledWith(
      "getFriendSquareCompletionHistory: failed to read completion history",
      expect.any(Error),
    );
  });

  it("refuses a friend the history of a hidden square without reading it", async () => {
    vi.mocked(getCard).mockResolvedValue({
      ...card,
      squares: [{ ...card.squares[0], hiddenFromFriends: true }],
    });

    await expect(getFriendSquareCompletionHistory(OWNER, card.id, "sq-1")).resolves.toEqual({
      ok: false,
      error: "Square not found.",
    });
    expect(getCompletionsForSquare).not.toHaveBeenCalled();
    expect(getCompletionPhotoSignedUrl).not.toHaveBeenCalled();
  });

  it("still lets the owner read a hidden square's history", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getCard).mockResolvedValue({
      ...card,
      squares: [{ ...card.squares[0], hiddenFromFriends: true }],
      archivedAt: new Date("2026-12-01T00:00:00.000Z"),
    });

    const result = await getFriendSquareCompletionHistory(OWNER, card.id, "sq-1");

    expect(result).toMatchObject({ ok: true, entries: [{ id: "c-1" }, { id: "c-2" }] });
  });
});
