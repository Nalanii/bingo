import { describe, expect, it } from "vitest";
import {
  compareCompletionsNewestFirst,
  compareCompletionsOldestFirst,
  completionOrderTime,
  latestCompletedAt,
} from "./completion-order";

const d = (iso: string) => new Date(iso);

describe("completionOrderTime", () => {
  it("prefers completedAt over loggedAt", () => {
    expect(
      completionOrderTime({
        id: "a",
        completedAt: d("2026-01-01T00:00:00Z"),
        loggedAt: d("2026-02-01T00:00:00Z"),
      }),
    ).toBe(d("2026-01-01T00:00:00Z").getTime());
  });

  it("falls back to loggedAt when undated", () => {
    expect(
      completionOrderTime({ id: "a", completedAt: null, loggedAt: d("2026-02-01T00:00:00Z") }),
    ).toBe(d("2026-02-01T00:00:00Z").getTime());
  });

  it("returns 0 when both are missing", () => {
    expect(completionOrderTime({ id: "a", completedAt: null })).toBe(0);
  });

  it("accepts ISO strings", () => {
    expect(completionOrderTime({ id: "a", completedAt: "2026-01-01T00:00:00.000Z" })).toBe(
      d("2026-01-01T00:00:00Z").getTime(),
    );
  });
});

describe("completion ordering", () => {
  const dated = [
    { id: "a", completedAt: d("2026-01-01T00:00:00Z") },
    { id: "b", completedAt: d("2026-03-01T00:00:00Z") },
    { id: "c", completedAt: d("2026-02-01T00:00:00Z") },
  ];

  it("sorts dated entries newest first", () => {
    expect([...dated].sort(compareCompletionsNewestFirst).map((c) => c.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("sorts dated entries oldest first", () => {
    expect([...dated].sort(compareCompletionsOldestFirst).map((c) => c.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  it("orders undated entries by loggedAt", () => {
    const undated = [
      { id: "a", completedAt: null, loggedAt: d("2026-01-01T00:00:00Z") },
      { id: "b", completedAt: null, loggedAt: d("2026-02-01T00:00:00Z") },
    ];
    expect(undated.sort(compareCompletionsNewestFirst).map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("interleaves dated and undated entries", () => {
    const mixed = [
      {
        id: "dated-old",
        completedAt: d("2026-01-01T00:00:00Z"),
        loggedAt: d("2026-01-01T00:00:00Z"),
      },
      { id: "undated", completedAt: null, loggedAt: d("2026-02-01T00:00:00Z") },
      {
        id: "dated-new",
        completedAt: d("2026-03-01T00:00:00Z"),
        loggedAt: d("2026-03-02T00:00:00Z"),
      },
    ];
    expect(mixed.sort(compareCompletionsNewestFirst).map((c) => c.id)).toEqual([
      "dated-new",
      "undated",
      "dated-old",
    ]);
  });

  it("keeps legacy entries without loggedAt in date order", () => {
    const legacy = [
      { id: "a", completedAt: d("2026-01-01T00:00:00Z") },
      { id: "b", completedAt: d("2026-02-01T00:00:00Z") },
    ];
    expect(legacy.sort(compareCompletionsNewestFirst).map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("breaks ties by ascending id in both directions", () => {
    const tied = [
      { id: "b", completedAt: d("2026-01-01T00:00:00Z") },
      { id: "a", completedAt: d("2026-01-01T00:00:00Z") },
    ];
    expect([...tied].sort(compareCompletionsNewestFirst).map((c) => c.id)).toEqual(["a", "b"]);
    expect([...tied].sort(compareCompletionsOldestFirst).map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("mixes Date and string inputs", () => {
    const entries = [
      { id: "a", completedAt: "2026-01-01T00:00:00.000Z" },
      { id: "b", completedAt: d("2026-02-01T00:00:00Z") },
    ];
    expect(entries.sort(compareCompletionsNewestFirst).map((c) => c.id)).toEqual(["b", "a"]);
  });
});

describe("latestCompletedAt", () => {
  it("returns the newest dated completedAt as ISO", () => {
    expect(
      latestCompletedAt([
        { id: "a", completedAt: d("2026-01-01T00:00:00Z") },
        { id: "b", completedAt: null, loggedAt: d("2026-05-01T00:00:00Z") },
        { id: "c", completedAt: "2026-03-01T00:00:00.000Z" },
      ]),
    ).toBe("2026-03-01T00:00:00.000Z");
  });

  it("returns undefined when none is dated", () => {
    expect(
      latestCompletedAt([{ id: "a", completedAt: null, loggedAt: d("2026-01-01T00:00:00Z") }]),
    ).toBeUndefined();
    expect(latestCompletedAt([])).toBeUndefined();
  });
});
