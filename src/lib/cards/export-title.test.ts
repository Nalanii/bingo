import { describe, expect, it } from "vitest";
import { estimateTitleLines } from "./export-title";

const FONT_SIZE = 57;
const WIDTH = 1016;

describe("estimateTitleLines", () => {
  it("keeps a short title on one line", () => {
    expect(estimateTitleLines("Nalani's 2026 Bingo", FONT_SIZE, WIDTH, -1)).toBe(1);
  });

  it("wraps a long title onto a second line", () => {
    expect(
      estimateTitleLines("The Big Summer Adventure Bingo Card for 2026", FONT_SIZE, WIDTH, -1),
    ).toBe(2);
  });

  it("splits a single word wider than the line across lines", () => {
    expect(estimateTitleLines("W".repeat(40), FONT_SIZE, WIDTH)).toBe(3);
  });

  it("treats an empty title as one line", () => {
    expect(estimateTitleLines("   ", FONT_SIZE, WIDTH)).toBe(1);
  });

  it("errs toward wrapping for non-ASCII characters", () => {
    expect(estimateTitleLines("🎉".repeat(18), FONT_SIZE, WIDTH)).toBe(2);
  });
});
