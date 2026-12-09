// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  db,
  adminAuth,
  order,
  queries,
  state,
  deleteCard,
  listFriendUids,
  removeFriendship,
  deleteAllProfilePhotos,
} = vi.hoisted(() => {
  const order: string[] = [];
  const queries: { collection: string; field: string; op: string; value: unknown }[] = [];
  const state = {
    cardIds: [] as string[],
    codeIds: [] as string[],
    cardCount: 0,
    friendCount: 0,
  };

  const countQuery = (n: () => number) => ({
    count: () => ({ get: async () => ({ data: () => ({ count: n() }) }) }),
  });

  const db = {
    collection: vi.fn((name: string) => ({
      where: vi.fn((field: string, op: string, value: unknown) => {
        queries.push({ collection: name, field, op, value });
        const ids = () => (name === "cards" ? state.cardIds : state.codeIds);
        return {
          get: async () => ({
            docs: ids().map((id) => ({ id, ref: { path: `${name}/${id}` } })),
          }),
          ...countQuery(() => state.cardCount),
        };
      }),
      doc: vi.fn((id: string) => ({
        path: `${name}/${id}`,
        collection: vi.fn(() => countQuery(() => state.friendCount)),
      })),
    })),
    batch: vi.fn(),
    recursiveDelete: vi.fn(),
  };

  const adminAuth = { revokeRefreshTokens: vi.fn(), deleteUser: vi.fn() };
  return {
    db,
    adminAuth,
    order,
    queries,
    state,
    deleteCard: vi.fn(),
    listFriendUids: vi.fn(),
    removeFriendship: vi.fn(),
    deleteAllProfilePhotos: vi.fn(),
  };
});

vi.mock("@/lib/firebase/admin", () => ({ db, adminAuth }));
vi.mock("@/lib/firestore/cards", () => ({ deleteCard, FIRESTORE_BATCH_LIMIT: 500 }));
vi.mock("@/lib/firestore/friends", () => ({ listFriendUids, removeFriendship }));
vi.mock("@/lib/firebase/storage", () => ({ deleteAllProfilePhotos }));

import { deleteAccount, getAccountDeletionSummary } from "./account";

const batchDeletes: string[][] = [];

function authError(code: string) {
  return Object.assign(new Error(code), { code });
}

beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
  queries.length = 0;
  batchDeletes.length = 0;
  state.cardIds = ["card1", "card2"];
  state.codeIds = ["CODE1"];
  state.cardCount = 0;
  state.friendCount = 0;

  deleteCard.mockImplementation(async (id: string) => void order.push(`card:${id}`));
  listFriendUids.mockResolvedValue(["f1", "f2"]);
  removeFriendship.mockImplementation(
    async (uid: string, friend: string) => void order.push(`friend:${uid}:${friend}`),
  );
  deleteAllProfilePhotos.mockImplementation(async () => void order.push("photos"));
  db.recursiveDelete.mockImplementation(async () => void order.push("profile"));
  db.batch.mockImplementation(() => {
    const paths: string[] = [];
    return {
      delete: vi.fn((ref: { path: string }) => void paths.push(ref.path)),
      commit: vi.fn(async () => {
        batchDeletes.push(paths);
        order.push("codes");
      }),
    };
  });
  adminAuth.revokeRefreshTokens.mockImplementation(async () => void order.push("revoke"));
  adminAuth.deleteUser.mockImplementation(async () => void order.push("deleteUser"));
});

describe("deleteAccount", () => {
  it("deletes every card the owner query returns, filtering on ownerId", async () => {
    await deleteAccount("u1");

    expect(queries).toContainEqual({
      collection: "cards",
      field: "ownerId",
      op: "==",
      value: "u1",
    });
    expect(deleteCard).toHaveBeenCalledTimes(2);
    expect(deleteCard).toHaveBeenCalledWith("card1");
    expect(deleteCard).toHaveBeenCalledWith("card2");
  });

  it("removes every friendship", async () => {
    await deleteAccount("u1");

    expect(removeFriendship).toHaveBeenCalledWith("u1", "f1");
    expect(removeFriendship).toHaveBeenCalledWith("u1", "f2");
    expect(removeFriendship).toHaveBeenCalledTimes(2);
  });

  it("deletes every friendCodes doc whose uid matches", async () => {
    await deleteAccount("u1");

    expect(queries).toContainEqual({
      collection: "friendCodes",
      field: "uid",
      op: "==",
      value: "u1",
    });
    expect(batchDeletes).toEqual([["friendCodes/CODE1"]]);
  });

  it("deletes friend-code docs in batches of at most 500", async () => {
    state.codeIds = Array.from({ length: 1001 }, (_, i) => `C${i}`);

    await deleteAccount("u1");

    expect(batchDeletes.map((paths) => paths.length)).toEqual([500, 500, 1]);
  });

  it("deletes profile pictures and recursively deletes the profile", async () => {
    await deleteAccount("u1");

    expect(deleteAllProfilePhotos).toHaveBeenCalledWith("u1");
    expect(db.recursiveDelete).toHaveBeenCalledWith(
      expect.objectContaining({ path: "profiles/u1" }),
    );
  });

  it("revokes tokens and deletes the Auth user only after all data steps", async () => {
    await deleteAccount("u1");

    expect(adminAuth.revokeRefreshTokens).toHaveBeenCalledWith("u1");
    expect(adminAuth.deleteUser).toHaveBeenCalledWith("u1");
    // Friend-code lookups go before friendships: nobody can add the user as a
    // friend once the lookup is gone, so no friendship sneaks in mid-deletion.
    expect(order).toEqual([
      "card:card1",
      "card:card2",
      "codes",
      "friend:u1:f1",
      "friend:u1:f2",
      "photos",
      "profile",
      "revoke",
      "deleteUser",
    ]);
  });

  it("treats auth/user-not-found from either Auth call as success", async () => {
    adminAuth.revokeRefreshTokens.mockRejectedValue(authError("auth/user-not-found"));
    adminAuth.deleteUser.mockRejectedValue(authError("auth/user-not-found"));

    await expect(deleteAccount("u1")).resolves.toBeUndefined();
    expect(adminAuth.deleteUser).toHaveBeenCalled();
  });

  it("rethrows any other Auth error", async () => {
    adminAuth.revokeRefreshTokens.mockRejectedValue(authError("auth/internal-error"));
    await expect(deleteAccount("u1")).rejects.toThrow("auth/internal-error");

    adminAuth.revokeRefreshTokens.mockResolvedValue(undefined);
    adminAuth.deleteUser.mockRejectedValue(authError("auth/internal-error"));
    await expect(deleteAccount("u1")).rejects.toThrow("auth/internal-error");
  });

  it("stops without deleting the Auth user when a data step throws", async () => {
    deleteAllProfilePhotos.mockRejectedValue(new Error("storage down"));

    await expect(deleteAccount("u1")).rejects.toThrow("storage down");
    expect(db.recursiveDelete).not.toHaveBeenCalled();
    expect(adminAuth.revokeRefreshTokens).not.toHaveBeenCalled();
    expect(adminAuth.deleteUser).not.toHaveBeenCalled();
  });

  it("succeeds on a rerun when nothing is left", async () => {
    state.cardIds = [];
    state.codeIds = [];
    listFriendUids.mockResolvedValue([]);
    adminAuth.revokeRefreshTokens.mockRejectedValue(authError("auth/user-not-found"));
    adminAuth.deleteUser.mockRejectedValue(authError("auth/user-not-found"));

    await expect(deleteAccount("u1")).resolves.toBeUndefined();
    expect(deleteCard).not.toHaveBeenCalled();
    expect(removeFriendship).not.toHaveBeenCalled();
    expect(db.batch).not.toHaveBeenCalled();
  });

  it.each(["", "a/b"])("throws for the invalid uid %j without touching db", async (uid) => {
    await expect(deleteAccount(uid)).rejects.toThrow();
    expect(db.collection).not.toHaveBeenCalled();
    expect(db.recursiveDelete).not.toHaveBeenCalled();
    expect(adminAuth.deleteUser).not.toHaveBeenCalled();
  });
});

describe("getAccountDeletionSummary", () => {
  it("returns the card and friend counts", async () => {
    state.cardCount = 4;
    state.friendCount = 7;

    await expect(getAccountDeletionSummary("u1")).resolves.toEqual({
      cardCount: 4,
      friendCount: 7,
    });
  });
});
