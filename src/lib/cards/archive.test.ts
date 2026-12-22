import { describe, expect, it } from "vitest";
import { isCardArchived, splitArchivedCards } from "./archive";

describe("isCardArchived", () => {
  it("is false when archivedAt is null", () => {
    expect(isCardArchived({ archivedAt: null })).toBe(false);
  });

  it("is false when archivedAt is missing (cards saved before archiving existed)", () => {
    expect(isCardArchived({})).toBe(false);
    expect(isCardArchived({ archivedAt: undefined })).toBe(false);
  });

  it("is true when archivedAt is a date", () => {
    expect(isCardArchived({ archivedAt: new Date("2026-01-01") })).toBe(true);
  });
});

describe("splitArchivedCards", () => {
  it("keeps active order and sorts archived newest-archived first", () => {
    const cards = [
      { id: "a", archivedAt: null },
      { id: "b", archivedAt: new Date("2026-02-01") },
      { id: "c", archivedAt: null },
      { id: "d", archivedAt: new Date("2026-03-01") },
      { id: "e", archivedAt: new Date("2026-01-01") },
    ];

    const { active, archived } = splitArchivedCards(cards);

    expect(active.map((c) => c.id)).toEqual(["a", "c"]);
    expect(archived.map((c) => c.id)).toEqual(["d", "b", "e"]);
  });

  it("returns empty lists for no cards", () => {
    expect(splitArchivedCards([])).toEqual({ active: [], archived: [] });
  });
});
