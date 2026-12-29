import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, profileDoc, codeDoc, transaction } = vi.hoisted(() => {
  const profileDoc = { get: vi.fn() };
  const codeDoc = { get: vi.fn() };
  const transaction = { getAll: vi.fn(), create: vi.fn(), set: vi.fn() };
  const db = {
    collection: vi.fn((name: string) => ({
      doc: vi.fn(() => (name === "friendCodes" ? codeDoc : { ...profileDoc, collection: vi.fn() })),
    })),
    runTransaction: vi.fn((fn: (t: typeof transaction) => unknown) => fn(transaction)),
  };
  return { db, profileDoc, codeDoc, transaction };
});

vi.mock("@/lib/firebase/admin", () => ({ db }));
vi.mock("@/lib/firebase/storage", () => ({ getProfilePhotoSignedUrl: vi.fn() }));

import { createFakeFirestore } from "@/test/fake-firestore";
import { ensureFriendCode, removeFriendship } from "./friends";

/** A snapshot stub exposing just what `ensureFriendCode` reads. */
function snapshot(exists: boolean, data: Record<string, unknown> = {}) {
  return { exists, get: (field: string) => data[field] };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ensureFriendCode", () => {
  it("returns the existing code without a transaction", async () => {
    profileDoc.get.mockResolvedValue(snapshot(true, { friendCode: "ABCD2345" }));

    await expect(ensureFriendCode("u1")).resolves.toBe("ABCD2345");
    expect(db.runTransaction).not.toHaveBeenCalled();
  });

  it("returns null and writes nothing when the profile doc doesn't exist", async () => {
    profileDoc.get.mockResolvedValue(snapshot(false));
    transaction.getAll.mockResolvedValue([snapshot(false), snapshot(false)]);

    await expect(ensureFriendCode("gone")).resolves.toBeNull();
    expect(transaction.create).not.toHaveBeenCalled();
    expect(transaction.set).not.toHaveBeenCalled();
    expect(db.runTransaction).toHaveBeenCalledTimes(1);
  });

  it("mints a code and writes the lookup doc and profile for an existing profile", async () => {
    profileDoc.get.mockResolvedValue(snapshot(true));
    transaction.getAll.mockResolvedValue([snapshot(true), snapshot(false)]);

    const code = await ensureFriendCode("u1");

    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    expect(transaction.create).toHaveBeenCalledWith(
      codeDoc,
      expect.objectContaining({ uid: "u1" }),
    );
    expect(transaction.set).toHaveBeenCalledWith(
      expect.anything(),
      { friendCode: code },
      { merge: true },
    );
  });
});

describe("removeFriendship", () => {
  const fake = createFakeFirestore();
  const collection = db.collection.getMockImplementation()!;
  const runTransaction = db.runTransaction.getMockImplementation()!;

  // These run against the in-memory fake rather than the stubs above.
  beforeEach(() => {
    fake.reset();
    db.collection.mockImplementation(fake.db.collection as unknown as typeof collection);
    db.runTransaction.mockImplementation(
      fake.db.runTransaction as unknown as typeof runTransaction,
    );
  });

  afterEach(() => {
    db.collection.mockImplementation(collection);
    db.runTransaction.mockImplementation(runTransaction);
  });

  it("removes both friend docs and the invitations between the two, and nothing else", async () => {
    const gone = [
      "profiles/a/friends/b",
      "profiles/b/friends/a",
      "profiles/a/cardInvites/from-b",
      "profiles/b/cardInvites/from-a",
    ];
    const kept = [
      "profiles/a/friends/c",
      "profiles/a/cardInvites/from-c",
      "profiles/b/cardInvites/from-c-too",
    ];
    for (const path of [...gone, ...kept]) {
      const fromUid = path.split("from-")[1]?.[0];
      fake.docs.set(path, fromUid ? { fromUid } : { since: new Date() });
    }

    await removeFriendship("a", "b");

    expect([...fake.docs.keys()].sort()).toEqual(kept.sort());
  });
});
