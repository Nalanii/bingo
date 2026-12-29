// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", async () => ({
  db: (await import("@/test/fake-firestore")).fake.db,
}));

import { fake } from "@/test/fake-firestore";
import { deleteCardInvite, deleteInvitesForCard } from "./card-invites";

const invite = (uid: string, cardId: string) => `profiles/${uid}/cardInvites/${cardId}`;

beforeEach(() => {
  fake.reset();
});

describe("deleteInvitesForCard", () => {
  it("removes only that card's invitations", async () => {
    for (const path of [invite("f1", "c1"), invite("f2", "c1"), invite("f1", "c2")]) {
      fake.docs.set(path, { fromUid: "me" });
    }

    await deleteInvitesForCard("c1", ["f1", "f2", "f3"]);

    expect([...fake.docs.keys()]).toEqual([invite("f1", "c2")]);
  });

  it("deletes in batches of at most 500", async () => {
    const friendUids = Array.from({ length: 1001 }, (_, i) => `f${i}`);

    await deleteInvitesForCard("c1", friendUids);

    expect(fake.batchSizes).toEqual([500, 500, 1]);
  });

  it("does nothing without friends", async () => {
    await deleteInvitesForCard("c1", []);

    expect(fake.batchSizes).toEqual([]);
  });
});

describe("deleteCardInvite", () => {
  it("removes one user's invitation", async () => {
    fake.docs.set(invite("f1", "c1"), { fromUid: "me" });
    fake.docs.set(invite("f2", "c1"), { fromUid: "me" });

    await deleteCardInvite("f1", "c1");

    expect([...fake.docs.keys()]).toEqual([invite("f2", "c1")]);
  });

  it("is fine with a missing invitation", async () => {
    await expect(deleteCardInvite("f1", "c1")).resolves.toBeUndefined();
  });
});
