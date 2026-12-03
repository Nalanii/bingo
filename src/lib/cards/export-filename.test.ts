import { describe, expect, it } from "vitest";
import { exportFileName } from "./export-filename";

describe("exportFileName", () => {
  it("slugifies the card name and appends a 1-based page number", () => {
    expect(exportFileName("Weekend Fun!", 0)).toBe("weekend-fun-1.png");
  });

  it("falls back to a default name when the slug is empty", () => {
    expect(exportFileName("  ", 2)).toBe("bingo-card-3.png");
  });

  it("collapses runs of punctuation and whitespace into a single dash", () => {
    expect(exportFileName("2026 Goals / Q1", 1)).toBe("2026-goals-q1-2.png");
  });
});
