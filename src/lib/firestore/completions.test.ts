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

import { getSortedCompletionDocs, updateCompletionDate } from "./completions";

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
