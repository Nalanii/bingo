// @vitest-environment node
import type { DocumentSnapshot, Transaction } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  db,
  events,
  getCompletions,
  deleteAllCompletionPhotos,
  deleteInvitesForCard,
  listFriendUids,
} = vi.hoisted(() => {
  const events: string[] = [];
  const completionRef = (id: string) => ({ path: `completion/${id}` });
  const cardRef = {
    path: "card",
    collection: vi.fn(() => ({ doc: vi.fn((id: string) => completionRef(id)) })),
    delete: vi.fn(async () => {
      events.push("card:delete");
    }),
    id: "new-id",
    set: vi.fn(async (data: Record<string, unknown>) => void data),
    update: vi.fn(async (data: Record<string, unknown>) => void data),
    get: vi.fn(),
  };
  const query = {
    where: vi.fn(() => query),
    orderBy: vi.fn(() => query),
    get: vi.fn(),
  };
  const db = {
    collection: vi.fn(() => ({ doc: vi.fn(() => cardRef), where: query.where })),
    batch: vi.fn(),
    runTransaction: vi.fn(),
    cardRef,
    query,
  };
  return {
    db,
    events,
    getCompletions: vi.fn(),
    deleteAllCompletionPhotos: vi.fn(),
    deleteInvitesForCard: vi.fn(),
    listFriendUids: vi.fn(),
  };
});

vi.mock("@/lib/firebase/admin", () => ({ db }));
vi.mock("@/lib/firestore/completions", () => ({ getCompletions }));
vi.mock("@/lib/firebase/storage", () => ({ deleteAllCompletionPhotos }));
vi.mock("@/lib/firestore/card-invites", () => ({ deleteInvitesForCard }));
vi.mock("@/lib/firestore/friends", () => ({ listFriendUids }));
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { delete: () => "__DELETE__" },
}));

import {
  archiveCard,
  CardNotFoundError,
  createCard,
  createDraft,
  deleteCard,
  DraftNotFoundError,
  FIRESTORE_BATCH_LIMIT,
  getCard,
  getDraft,
  listCardsAndDraftsByOwner,
  listCardsByOwner,
  publishDraft,
  toCard,
  unarchiveCard,
  updateDraft,
  type DraftFields,
} from "./cards";

const batchSizes: number[] = [];

function makeCompletions(count: number, withPhotos = false) {
  return Array.from({ length: count }, (_, i) => ({
    id: `c${i}`,
    ...(withPhotos ? { photoPath: `completion-photos/card1/c${i}.png` } : {}),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  events.length = 0;
  batchSizes.length = 0;
  // A transaction whose reads and writes go straight to the single mocked card ref.
  db.runTransaction.mockImplementation(async (fn: (transaction: unknown) => Promise<unknown>) =>
    fn({
      get: (ref: { get: () => Promise<unknown> }) => ref.get(),
      update: (ref: { update: (data: unknown) => unknown }, data: unknown) => ref.update(data),
    }),
  );
  deleteAllCompletionPhotos.mockImplementation(async (cardId: string) => {
    events.push(`photos:${cardId}`);
  });
  db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ownerId: "u1" }));
  listFriendUids.mockResolvedValue(["f1", "f2"]);
  deleteInvitesForCard.mockImplementation(async () => void events.push("invites"));
  db.batch.mockImplementation(() => {
    let size = 0;
    return {
      delete: vi.fn(() => {
        size += 1;
      }),
      commit: vi.fn(async () => {
        batchSizes.push(size);
        events.push(`batch:${size}`);
      }),
    };
  });
});

describe("deleteCard", () => {
  it("exposes the Firestore batch limit", () => {
    expect(FIRESTORE_BATCH_LIMIT).toBe(500);
  });

  it("deletes the card's whole photo folder before any doc", async () => {
    getCompletions.mockResolvedValue(makeCompletions(2, true));

    await deleteCard("card1");

    expect(deleteAllCompletionPhotos).toHaveBeenCalledTimes(1);
    expect(deleteAllCompletionPhotos).toHaveBeenCalledWith("card1");
    expect(events).toEqual(["photos:card1", "batch:2", "invites", "card:delete"]);
  });

  it("sweeps the photo folder even when no completion references a photo", async () => {
    // Failed rollbacks elsewhere can leave files in the folder that nothing points to.
    getCompletions.mockResolvedValue(makeCompletions(2));

    await deleteCard("card1");

    expect(deleteAllCompletionPhotos).toHaveBeenCalledWith("card1");
    expect(events[0]).toBe("photos:card1");
  });

  it("deletes no doc when the photo sweep fails", async () => {
    getCompletions.mockResolvedValue(makeCompletions(2, true));
    deleteAllCompletionPhotos.mockRejectedValue(new Error("storage down"));

    await expect(deleteCard("card1")).rejects.toThrow("storage down");
    expect(db.batch).not.toHaveBeenCalled();
    expect(events).not.toContain("card:delete");
  });

  it("deletes 1,201 completions across 3 batches of at most 500", async () => {
    getCompletions.mockResolvedValue(makeCompletions(1201));

    await deleteCard("card1");

    expect(batchSizes).toEqual([500, 500, 201]);
    expect(Math.max(...batchSizes)).toBeLessThanOrEqual(FIRESTORE_BATCH_LIMIT);
  });

  it("deletes the card doc only after every completion batch committed", async () => {
    getCompletions.mockResolvedValue(makeCompletions(1201));

    await deleteCard("card1");

    expect(events).toEqual([
      "photos:card1",
      "batch:500",
      "batch:500",
      "batch:201",
      "invites",
      "card:delete",
    ]);
  });

  it("just deletes the card when it has no completions", async () => {
    getCompletions.mockResolvedValue([]);

    await deleteCard("card1");

    expect(db.batch).not.toHaveBeenCalled();
    expect(events).toEqual(["photos:card1", "invites", "card:delete"]);
  });

  it("removes the invitations the owner's friends hold, before the card doc", async () => {
    getCompletions.mockResolvedValue([]);

    await deleteCard("card1");

    expect(listFriendUids).toHaveBeenCalledWith("u1");
    expect(deleteInvitesForCard).toHaveBeenCalledWith("card1", ["f1", "f2"]);
    expect(events.indexOf("invites")).toBeLessThan(events.indexOf("card:delete"));
  });

  it("keeps the card doc when removing invitations fails, so a rerun can finish", async () => {
    getCompletions.mockResolvedValue([]);
    deleteInvitesForCard.mockRejectedValue(new Error("boom"));

    await expect(deleteCard("card1")).rejects.toThrow("boom");
    expect(events).not.toContain("card:delete");
  });

  it("skips the invitations when the card doc is already gone", async () => {
    getCompletions.mockResolvedValue([]);
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", undefined));

    await deleteCard("card1");

    expect(listFriendUids).not.toHaveBeenCalled();
    expect(deleteInvitesForCard).not.toHaveBeenCalled();
    expect(events).toContain("card:delete");
  });

  it("does not delete the card doc when a completion batch fails", async () => {
    getCompletions.mockResolvedValue(makeCompletions(600));
    let calls = 0;
    db.batch.mockImplementation(() => ({
      delete: vi.fn(),
      commit: vi.fn(async () => {
        calls += 1;
        if (calls === 2) throw new Error("boom");
      }),
    }));

    await expect(deleteCard("card1")).rejects.toThrow("boom");
    expect(events).not.toContain("card:delete");
  });
});

const draftFields: DraftFields = {
  name: "My draft",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "RANDOM",
  visibleToFriends: false,
  customFreeSpaceLabel: "Mine",
  squares: [{ label: "a", kind: "CHECK", goal: 1 }],
};

function fakeDoc(id: string, data: Record<string, unknown> | undefined) {
  return { id, exists: data !== undefined, data: () => data };
}

describe("createDraft", () => {
  it("writes a DRAFT doc with draftSquares and no real squares", async () => {
    const id = await createDraft("user1", draftFields);

    expect(id).toBe("new-id");
    expect(db.cardRef.set).toHaveBeenCalledTimes(1);
    const written = db.cardRef.set.mock.calls[0][0];
    expect(written).toMatchObject({
      ownerId: "user1",
      status: "DRAFT",
      name: "My draft",
      gridSize: 3,
      hasFreeSpace: true,
      layout: "RANDOM",
      visibleToFriends: false,
      customFreeSpaceLabel: "Mine",
      draftSquares: draftFields.squares,
      squares: [],
    });
    expect(written.createdAt).toBeInstanceOf(Date);
    expect(written.updatedAt).toBe(written.createdAt);
  });
});

describe("updateDraft", () => {
  beforeEach(() => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ownerId: "u1", status: "DRAFT" }));
  });

  it("refuses to write unless the doc is still the caller's draft", async () => {
    const stale = [
      fakeDoc("card1", undefined),
      fakeDoc("card1", { ownerId: "u1", status: "ACTIVE" }),
      fakeDoc("card1", { ownerId: "u1" }),
      fakeDoc("card1", { ownerId: "someone-else", status: "DRAFT" }),
    ];
    for (const doc of stale) {
      db.cardRef.get.mockResolvedValue(doc);
      await expect(updateDraft("card1", "u1", draftFields)).rejects.toBeInstanceOf(
        DraftNotFoundError,
      );
    }
    expect(db.cardRef.update).not.toHaveBeenCalled();
  });

  it("updates the draft fields and updatedAt only", async () => {
    await updateDraft("card1", "u1", draftFields);

    const updated = db.cardRef.update.mock.calls[0][0];
    expect(Object.keys(updated).sort()).toEqual(
      [
        "customFreeSpaceHiddenFromFriends",
        "customFreeSpaceLabel",
        "draftSquares",
        "gridSize",
        "hasFreeSpace",
        "layout",
        "name",
        "updatedAt",
        "visibleToFriends",
      ].sort(),
    );
    expect(updated.draftSquares).toEqual(draftFields.squares);
    expect(updated.updatedAt).toBeInstanceOf(Date);
  });
});

describe("getDraft", () => {
  it("returns null for a missing doc", async () => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", undefined));
    expect(await getDraft("card1")).toBeNull();
  });

  it("returns null for an active card", async () => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ownerId: "u", status: "ACTIVE" }));
    expect(await getDraft("card1")).toBeNull();
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ownerId: "u" }));
    expect(await getDraft("card1")).toBeNull();
  });

  it("returns the draft and fills in defaults", async () => {
    db.cardRef.get.mockResolvedValue(
      fakeDoc("card1", {
        ownerId: "u",
        status: "DRAFT",
        name: "D",
        gridSize: 5,
        hasFreeSpace: false,
        layout: "SET",
        squares: [],
      }),
    );

    expect(await getDraft("card1")).toEqual({
      id: "card1",
      ownerId: "u",
      name: "D",
      gridSize: 5,
      hasFreeSpace: false,
      layout: "SET",
      visibleToFriends: true,
      customFreeSpaceLabel: null,
      customFreeSpaceHiddenFromFriends: false,
      squares: [],
    });
  });
});

describe("getCard status", () => {
  const base = { ownerId: "u", name: "C", gridSize: 3, hasFreeSpace: false, layout: "SET" };

  it("treats a missing status as ACTIVE", async () => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", base));
    expect((await getCard("card1"))?.status).toBe("ACTIVE");
  });

  it("maps DRAFT to DRAFT", async () => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ...base, status: "DRAFT", squares: [] }));
    const card = await getCard("card1");
    expect(card?.status).toBe("DRAFT");
    expect(card?.squares).toEqual([]);
  });
});

describe("archivedAt mapping", () => {
  const base = { ownerId: "u", name: "C", gridSize: 3, hasFreeSpace: false, layout: "SET" };
  const archivedDate = new Date("2026-05-01T00:00:00Z");

  it("maps a stored Timestamp to a Date in getCard", async () => {
    db.cardRef.get.mockResolvedValue(
      fakeDoc("card1", { ...base, archivedAt: { toDate: () => archivedDate } }),
    );
    expect((await getCard("card1"))?.archivedAt).toBe(archivedDate);
  });

  it("maps a missing or null archivedAt to null in getCard", async () => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", base));
    expect((await getCard("card1"))?.archivedAt).toBeNull();
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ...base, archivedAt: null }));
    expect((await getCard("card1"))?.archivedAt).toBeNull();
  });

  it("maps archivedAt in the owner listing", async () => {
    db.query.get.mockResolvedValue({
      docs: [
        fakeDoc("c1", { ...base, archivedAt: { toDate: () => archivedDate } }),
        fakeDoc("c2", base),
      ],
    });
    const cards = await listCardsByOwner("u");
    expect(cards.map((c) => c.archivedAt)).toEqual([archivedDate, null]);
  });
});

describe.each([
  ["archiveCard", archiveCard],
  ["unarchiveCard", unarchiveCard],
])("%s ownership checks", (_name, fn) => {
  it("throws CardNotFoundError for a missing doc, wrong owner or a draft", async () => {
    const bad = [
      fakeDoc("card1", undefined),
      fakeDoc("card1", { ownerId: "someone-else", status: "ACTIVE" }),
      fakeDoc("card1", { ownerId: "u1", status: "DRAFT" }),
    ];
    for (const doc of bad) {
      db.cardRef.get.mockResolvedValue(doc);
      await expect(fn("card1", "u1")).rejects.toBeInstanceOf(CardNotFoundError);
    }
    expect(db.cardRef.update).not.toHaveBeenCalled();
  });
});

describe("archiveCard", () => {
  it("sets archivedAt to a Date and does not touch updatedAt", async () => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ownerId: "u1" }));

    await archiveCard("card1", "u1");

    const updated = db.cardRef.update.mock.calls[0][0];
    expect(Object.keys(updated)).toEqual(["archivedAt"]);
    expect(updated.archivedAt).toBeInstanceOf(Date);
  });

  it("leaves an already archived card unchanged", async () => {
    db.cardRef.get.mockResolvedValue(
      fakeDoc("card1", { ownerId: "u1", archivedAt: { toDate: () => new Date() } }),
    );

    await archiveCard("card1", "u1");

    expect(db.cardRef.update).not.toHaveBeenCalled();
  });
});

describe("unarchiveCard", () => {
  it("sets archivedAt to null and does not touch updatedAt", async () => {
    db.cardRef.get.mockResolvedValue(
      fakeDoc("card1", { ownerId: "u1", archivedAt: { toDate: () => new Date() } }),
    );

    await unarchiveCard("card1", "u1");

    expect(db.cardRef.update).toHaveBeenCalledWith({ archivedAt: null });
  });
});

describe("publishDraft", () => {
  const squares = [
    { id: "s1", position: 0, label: "a", kind: "CHECK" as const, goal: 1, isFreeSpace: false },
  ];
  const input = {
    name: "Final",
    gridSize: 3,
    hasFreeSpace: false,
    layout: "SET" as const,
    squares,
    visibleToFriends: true,
  };

  beforeEach(() => {
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", { ownerId: "u1", status: "DRAFT" }));
  });

  it("refuses to publish a missing, already published or foreign draft", async () => {
    const stale = [
      fakeDoc("card1", undefined),
      fakeDoc("card1", { ownerId: "u1", status: "ACTIVE" }),
      fakeDoc("card1", { ownerId: "someone-else", status: "DRAFT" }),
    ];
    for (const doc of stale) {
      db.cardRef.get.mockResolvedValue(doc);
      await expect(publishDraft("card1", "u1", input)).rejects.toBeInstanceOf(DraftNotFoundError);
    }
    expect(db.cardRef.update).not.toHaveBeenCalled();
  });

  it("activates the card, sets squares, and deletes draft-only fields", async () => {
    await publishDraft("card1", "u1", input);

    const updated = db.cardRef.update.mock.calls[0][0];
    expect(updated).toMatchObject({
      status: "ACTIVE",
      name: "Final",
      gridSize: 3,
      hasFreeSpace: false,
      layout: "SET",
      squares,
      visibleToFriends: true,
      draftSquares: "__DELETE__",
      customFreeSpaceLabel: "__DELETE__",
      customFreeSpaceHiddenFromFriends: "__DELETE__",
    });
    expect(updated.updatedAt).toBeInstanceOf(Date);
  });
});

describe("listing cards and drafts", () => {
  const stored = (status?: string) => ({
    name: "n",
    gridSize: 3,
    hasFreeSpace: false,
    layout: "SET",
    ...(status ? { status } : {}),
  });

  beforeEach(() => {
    db.query.get.mockResolvedValue({
      docs: [
        fakeDoc("d1", stored("DRAFT")),
        fakeDoc("c1", stored()),
        fakeDoc("d2", stored("DRAFT")),
        fakeDoc("c2", stored("ACTIVE")),
      ],
    });
  });

  it("splits docs by status and treats a missing status as a card", async () => {
    const { cards, drafts } = await listCardsAndDraftsByOwner("u");

    expect(cards.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(drafts.map((d) => d.id)).toEqual(["d1", "d2"]);
  });

  it("listCardsByOwner excludes drafts", async () => {
    const cards = await listCardsByOwner("u");
    expect(cards.map((c) => c.id)).toEqual(["c1", "c2"]);
  });
});

describe("hidden square flags in storage", () => {
  const hidden = { label: "a", kind: "CHECK" as const, goal: 1, hiddenFromFriends: true };
  const stored = {
    ownerId: "u1",
    status: "DRAFT",
    name: "n",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
  };

  beforeEach(() => {
    db.cardRef.set.mockClear();
    db.cardRef.update.mockClear();
    db.cardRef.get.mockResolvedValue(fakeDoc("card1", stored));
  });

  it("stores draft flags and the custom center flag", async () => {
    const fields = { ...draftFields, customFreeSpaceHiddenFromFriends: true, squares: [hidden] };

    await createDraft("u1", fields);
    await updateDraft("card1", "u1", fields);

    for (const [written] of [db.cardRef.set.mock.calls[0], db.cardRef.update.mock.calls[0]]) {
      expect(written).toMatchObject({
        customFreeSpaceHiddenFromFriends: true,
        draftSquares: [hidden],
      });
    }
  });

  it("writes an explicit false so a draft's custom center can be unhidden", async () => {
    await updateDraft("card1", "u1", draftFields);

    expect(db.cardRef.update.mock.calls[0][0].customFreeSpaceHiddenFromFriends).toBe(false);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])("reads a stored custom center flag of %s as %s", async (value, expected) => {
    db.cardRef.get.mockResolvedValue(
      fakeDoc("card1", { ...stored, customFreeSpaceHiddenFromFriends: value }),
    );

    expect((await getDraft("card1"))?.customFreeSpaceHiddenFromFriends).toBe(expected);
  });

  it("publishes squares with their flags", async () => {
    const squares = [{ ...hidden, id: "s1", position: 0, isFreeSpace: false }];

    await publishDraft("card1", "u1", {
      name: "n",
      gridSize: 3,
      hasFreeSpace: true,
      layout: "SET",
      squares,
      visibleToFriends: true,
    });

    expect(db.cardRef.update.mock.calls[0][0].squares).toEqual(squares);
  });
});

describe("creating inside a transaction", () => {
  it("has createCard and createDraft create through the transaction, not the ref", async () => {
    const transaction = { create: vi.fn() };

    await createCard(
      {
        ownerId: "u1",
        name: "n",
        gridSize: 3,
        hasFreeSpace: false,
        layout: "SET",
        squares: [],
        visibleToFriends: true,
      },
      transaction as unknown as Transaction,
    );
    await createDraft("u1", draftFields, transaction as unknown as Transaction);

    expect(db.cardRef.set).not.toHaveBeenCalled();
    expect(transaction.create.mock.calls.map(([, data]) => data.status)).toEqual([
      undefined,
      "DRAFT",
    ]);
  });
});

describe("toCard", () => {
  it("returns null for a missing doc", () => {
    expect(toCard(fakeDoc("card1", undefined) as unknown as DocumentSnapshot)).toBeNull();
  });
});
