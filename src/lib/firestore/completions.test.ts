// @vitest-environment node
import { FieldValue } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, docRef } = vi.hoisted(() => {
  const docRef = { get: vi.fn(), update: vi.fn() };
  const db = {
    collection: vi.fn(() => ({
      doc: vi.fn(() => ({ collection: vi.fn(() => ({ doc: vi.fn(() => docRef) })) })),
    })),
  };
  return { db, docRef };
});

vi.mock("@/lib/firebase/admin", () => ({ db }));
// Calls straight through, so the tally itself runs.
vi.mock("next/cache", () => ({
  unstable_cache: vi.fn((fn: (...args: unknown[]) => unknown) => fn),
}));

import { unstable_cache } from "next/cache";
import {
  completionCountsTag,
  getCompletionCountsBySquare,
  getSortedCompletionDocs,
  updateCompletionDate,
} from "./completions";

const timestamp = (iso: string) => ({ toDate: () => new Date(iso) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSortedCompletionDocs", () => {
  it("orders legacy, undated and dated docs newest first, ties by ascending id", async () => {
    const make = (id: string, data: Record<string, unknown>) => ({
      id,
      data: () => ({ squareId: "sq-1", ...data }),
    });
    const docs = [
      make("legacy", { completedAt: timestamp("2026-01-01T00:00:00Z") }),
      make("undated", { loggedAt: timestamp("2026-03-01T00:00:00Z") }),
      make("dated-b", {
        completedAt: timestamp("2026-02-01T00:00:00Z"),
        loggedAt: timestamp("2026-04-01T00:00:00Z"),
      }),
      make("dated-a", {
        completedAt: timestamp("2026-02-01T00:00:00Z"),
        loggedAt: timestamp("2026-05-01T00:00:00Z"),
      }),
    ];
    const get = vi.fn().mockResolvedValue({ docs });
    db.collection.mockReturnValueOnce({
      doc: vi.fn(() => ({
        collection: vi.fn(() => ({ where: vi.fn(() => ({ get })) })),
      })),
    } as never);

    const sorted = await getSortedCompletionDocs("card-1", "sq-1");

    expect(sorted.map((doc) => doc.id)).toEqual(["undated", "dated-a", "dated-b", "legacy"]);
  });
});

describe("completionCountsTag", () => {
  it("scopes the tag to the card", () => {
    expect(completionCountsTag("card-1")).toBe("completion-counts:card-1");
  });
});

describe("getCompletionCountsBySquare", () => {
  function mockCompletionDocs(squareIds: string[]) {
    const get = vi.fn().mockResolvedValue({
      docs: squareIds.map((squareId) => ({ data: () => ({ squareId }) })),
    });
    const select = vi.fn(() => ({ get }));
    const doc = vi.fn(() => ({ collection: vi.fn(() => ({ select })) }));
    db.collection.mockReturnValueOnce({ doc } as never);
    return { doc, select };
  }

  it("tallies completions per square, reading only squareId", async () => {
    const { doc, select } = mockCompletionDocs(["sq-1", "sq-2", "sq-1", "sq-1"]);

    const counts = await getCompletionCountsBySquare("card-1");

    expect(counts).toEqual({ "sq-1": 3, "sq-2": 1 });
    expect(doc).toHaveBeenCalledWith("card-1");
    expect(select).toHaveBeenCalledWith("squareId");
  });

  it("returns an empty record for a card with no completions", async () => {
    mockCompletionDocs([]);

    expect(await getCompletionCountsBySquare("card-1")).toEqual({});
  });

  it("tags the cache entry with the card's counts tag", async () => {
    mockCompletionDocs([]);

    await getCompletionCountsBySquare("card-1");

    expect(unstable_cache).toHaveBeenCalledWith(expect.any(Function), expect.any(Array), {
      tags: ["completion-counts:card-1"],
    });
  });
});

describe("updateCompletionDate", () => {
  it("sets a date without reading the doc", async () => {
    const date = new Date("2026-02-01T00:00:00Z");

    await updateCompletionDate("card-1", "comp-1", date);

    expect(docRef.get).not.toHaveBeenCalled();
    expect(docRef.update).toHaveBeenCalledWith({ completedAt: date });
  });

  it("backfills loggedAt from the old completedAt on a legacy doc when clearing the date", async () => {
    const oldCompletedAt = timestamp("2026-01-01T00:00:00Z");
    docRef.get.mockResolvedValue({ data: () => ({ completedAt: oldCompletedAt }) });

    await updateCompletionDate("card-1", "comp-1", null);

    expect(docRef.update).toHaveBeenCalledTimes(1);
    expect(docRef.update).toHaveBeenCalledWith({
      completedAt: FieldValue.delete(),
      loggedAt: oldCompletedAt,
    });
  });

  it("does not overwrite an existing loggedAt when clearing the date", async () => {
    docRef.get.mockResolvedValue({
      data: () => ({
        completedAt: timestamp("2026-01-01T00:00:00Z"),
        loggedAt: timestamp("2026-03-01T00:00:00Z"),
      }),
    });

    await updateCompletionDate("card-1", "comp-1", null);

    expect(docRef.update).toHaveBeenCalledWith({ completedAt: FieldValue.delete() });
  });
});
