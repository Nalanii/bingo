// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({
  addFriendship: vi.fn(),
  areFriends: vi.fn(),
  getUidForFriendCode: vi.fn(),
  removeFriendship: vi.fn(),
}));

import { getUserCheckingRevocation } from "@/lib/auth";
import {
  addFriendship,
  areFriends,
  getUidForFriendCode,
  removeFriendship,
} from "@/lib/firestore/friends";
import { addFriend, removeFriend } from "./actions";

const ME = "user-1";
const FRIEND = "user-2";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: ME } as Awaited<
    ReturnType<typeof getUserCheckingRevocation>
  >);
  vi.mocked(getUidForFriendCode).mockResolvedValue(FRIEND);
  vi.mocked(addFriendship).mockResolvedValue(true);
  vi.mocked(areFriends).mockResolvedValue(true);
});

describe("addFriend", () => {
  it("adds the code's owner, normalizing the typed code", async () => {
    await expect(addFriend("abcd-2345")).resolves.toEqual({
      ok: true,
      friendUid: FRIEND,
      alreadyFriends: false,
    });
    expect(getUidForFriendCode).toHaveBeenCalledWith("ABCD2345");
    expect(addFriendship).toHaveBeenCalledWith(ME, FRIEND);
  });

  it("succeeds without re-adding when already friends", async () => {
    vi.mocked(addFriendship).mockResolvedValue(false);
    await expect(addFriend("ABCD2345")).resolves.toEqual({
      ok: true,
      friendUid: FRIEND,
      alreadyFriends: true,
    });
  });

  it("refuses your own code", async () => {
    vi.mocked(getUidForFriendCode).mockResolvedValue(ME);
    const result = await addFriend("ABCD2345");
    expect(result.ok).toBe(false);
    expect(addFriendship).not.toHaveBeenCalled();
  });

  it("refuses a malformed code without a lookup", async () => {
    const result = await addFriend("nope");
    expect(result.ok).toBe(false);
    expect(getUidForFriendCode).not.toHaveBeenCalled();
  });

  it("refuses a code no one has", async () => {
    vi.mocked(getUidForFriendCode).mockResolvedValue(null);
    const result = await addFriend("ABCD2345");
    expect(result.ok).toBe(false);
    expect(addFriendship).not.toHaveBeenCalled();
  });

  it("requires sign-in", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);
    const result = await addFriend("ABCD2345");
    expect(result.ok).toBe(false);
    expect(getUidForFriendCode).not.toHaveBeenCalled();
  });
});

describe("removeFriend", () => {
  it("removes the friendship on both sides", async () => {
    await expect(removeFriend(FRIEND)).resolves.toEqual({ ok: true });
    expect(removeFriendship).toHaveBeenCalledWith(ME, FRIEND);
  });

  it("refuses to remove someone who isn't a friend", async () => {
    vi.mocked(areFriends).mockResolvedValue(false);
    const result = await removeFriend(FRIEND);
    expect(result.ok).toBe(false);
    expect(removeFriendship).not.toHaveBeenCalled();
  });
});
