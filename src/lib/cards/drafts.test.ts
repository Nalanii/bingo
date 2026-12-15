import { describe, expect, it } from "vitest";
import { draftProgress, firstDraftStep } from "./drafts";
import type { DraftSquare } from "@/lib/firestore/cards";

function squares(labels: string[]): DraftSquare[] {
  return labels.map((label) => ({ label, kind: "CHECK", goal: 1 }));
}

describe("draftProgress", () => {
  it("counts labeled squares against the grid total", () => {
    const draft = {
      gridSize: 5,
      hasFreeSpace: true,
      squares: squares(["a", "b", "c", "d", "e"]),
    };
    expect(draftProgress(draft)).toEqual({ filled: 5, total: 24 });
  });

  it("does not count blank or whitespace labels", () => {
    const draft = { gridSize: 3, hasFreeSpace: false, squares: squares(["a", "", "   ", "b"]) };
    expect(draftProgress(draft)).toEqual({ filled: 2, total: 9 });
  });

  it("ignores squares beyond the total", () => {
    const labels = Array.from({ length: 12 }, (_, i) => `s${i}`);
    const draft = { gridSize: 3, hasFreeSpace: true, squares: squares(labels) };
    expect(draftProgress(draft)).toEqual({ filled: 8, total: 8 });
  });
});

describe("firstDraftStep", () => {
  const full = Array.from({ length: 8 }, (_, i) => `s${i}`);

  it("returns 1 when the custom free space is on but blank", () => {
    const draft = {
      gridSize: 3,
      hasFreeSpace: true,
      customFreeSpaceLabel: "",
      squares: squares(full),
    };
    expect(firstDraftStep(draft)).toBe(1);
  });

  it("returns 2 when squares are still missing", () => {
    const draft = {
      gridSize: 3,
      hasFreeSpace: true,
      customFreeSpaceLabel: "Mine",
      squares: squares(["a"]),
    };
    expect(firstDraftStep(draft)).toBe(2);
  });

  it("returns 3 when everything is filled in", () => {
    const draft = {
      gridSize: 3,
      hasFreeSpace: true,
      customFreeSpaceLabel: null,
      squares: squares(full),
    };
    expect(firstDraftStep(draft)).toBe(3);
  });
});
