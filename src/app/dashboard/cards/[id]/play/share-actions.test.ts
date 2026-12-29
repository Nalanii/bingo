// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getUser: vi.fn(), getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/card-sharing", () => ({ shareCard: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn(), listFriends: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ getCard: vi.fn(), getDraft: vi.fn() }));

import { getUserCheckingRevocation } from "@/lib/auth";
import { shareCard } from "@/lib/firestore/card-sharing";
import { listFriends } from "@/lib/firestore/friends";
import { loadShareFriends, shareCardCopy } from "./share-actions";

const ME = "user-1";
const signedOut = { ok: false, error: "You need to sign in to do that." };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: ME } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  vi.mocked(shareCard).mockResolvedValue("shared");
});

describe("loadShareFriends", () => {
  it("returns only the friends' public fields", async () => {
    vi.mocked(listFriends).mockResolvedValue([
      { uid: "f1", displayName: "Fay", avatarUrl: null, since: new Date() },
    ]);

    await expect(loadShareFriends()).resolves.toStrictEqual({
      ok: true,
      friends: [{ uid: "f1", displayName: "Fay", avatarUrl: null }],
    });
    expect(listFriends).toHaveBeenCalledWith(ME);
  });

  it("requires sign-in", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);

    await expect(loadShareFriends()).resolves.toEqual(signedOut);
    expect(listFriends).not.toHaveBeenCalled();
  });

  it("reports a failed lookup", async () => {
    vi.mocked(listFriends).mockRejectedValue(new Error("down"));

    await expect(loadShareFriends()).resolves.toEqual({
      ok: false,
      error: "Something went wrong loading your friends. Try again.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});

describe("shareCardCopy", () => {
  it("shares with each friend once", async () => {
    await expect(shareCardCopy("c1", ["f1", "f2", "f1"])).resolves.toEqual({ ok: true });
    expect(shareCard).toHaveBeenCalledWith(ME, "c1", ["f1", "f2"]);
  });

  it("requires sign-in", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);

    await expect(shareCardCopy("c1", ["f1"])).resolves.toEqual(signedOut);
    expect(shareCard).not.toHaveBeenCalled();
  });

  it.each(["", "a/b", 7, undefined])("refuses the card id %j", async (cardId) => {
    await expect(shareCardCopy(cardId as string, ["f1"])).resolves.toEqual({
      ok: false,
      error: "Card not found.",
    });
    expect(shareCard).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty list", []],
    ["not a list", "f1"],
    ["missing", undefined],
  ])("asks for a friend when the selection is %s", async (_why, friendUids) => {
    await expect(shareCardCopy("c1", friendUids as string[])).resolves.toEqual({
      ok: false,
      error: "Pick at least one friend.",
    });
    expect(shareCard).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty id", [""]],
    ["a path", ["a/b"]],
    ["a non-string", [7]],
    ["over 500 entries", Array.from({ length: 501 }, (_, i) => `f${i}`)],
  ])("refuses a selection with %s", async (_why, friendUids) => {
    await expect(shareCardCopy("c1", friendUids as string[])).resolves.toEqual({
      ok: false,
      error: "You can only share with friends.",
    });
    expect(shareCard).not.toHaveBeenCalled();
  });

  it.each([
    ["card-not-found", "Card not found."],
    ["archived", "This card is archived."],
    ["not-friends", "You can only share with friends."],
  ] as const)("explains a %s outcome", async (outcome, error) => {
    vi.mocked(shareCard).mockResolvedValue(outcome);

    await expect(shareCardCopy("c1", ["f1"])).resolves.toEqual({ ok: false, error });
  });

  it("reports a thrown error", async () => {
    vi.mocked(shareCard).mockRejectedValue(new Error("down"));

    await expect(shareCardCopy("c1", ["f1"])).resolves.toEqual({
      ok: false,
      error: "Something went wrong sharing your card. Try again.",
    });
    expect(console.error).toHaveBeenCalled();
  });
});
