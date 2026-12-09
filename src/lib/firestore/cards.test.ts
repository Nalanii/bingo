// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, events, getCompletions, deleteAllCompletionPhotos } = vi.hoisted(() => {
  const events: string[] = [];
  const completionRef = (id: string) => ({ path: `completion/${id}` });
  const cardRef = {
    path: "card",
    collection: vi.fn(() => ({ doc: vi.fn((id: string) => completionRef(id)) })),
    delete: vi.fn(async () => {
      events.push("card:delete");
    }),
  };
  const db = {
    collection: vi.fn(() => ({ doc: vi.fn(() => cardRef) })),
    batch: vi.fn(),
    cardRef,
  };
  return {
    db,
    events,
    getCompletions: vi.fn(),
    deleteAllCompletionPhotos: vi.fn(),
  };
});

vi.mock("@/lib/firebase/admin", () => ({ db }));
vi.mock("@/lib/firestore/completions", () => ({ getCompletions }));
vi.mock("@/lib/firebase/storage", () => ({ deleteAllCompletionPhotos }));

import { deleteCard, FIRESTORE_BATCH_LIMIT } from "./cards";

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
  deleteAllCompletionPhotos.mockImplementation(async (cardId: string) => {
    events.push(`photos:${cardId}`);
  });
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
    expect(events).toEqual(["photos:card1", "batch:2", "card:delete"]);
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

    expect(events).toEqual(["photos:card1", "batch:500", "batch:500", "batch:201", "card:delete"]);
  });

  it("just deletes the card when it has no completions", async () => {
    getCompletions.mockResolvedValue([]);

    await deleteCard("card1");

    expect(db.batch).not.toHaveBeenCalled();
    expect(events).toEqual(["photos:card1", "card:delete"]);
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
