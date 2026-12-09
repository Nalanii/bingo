import { describe, expect, it } from "vitest";
import { MAX_DISPLAY_NAME_LENGTH, normalizeDisplayName } from "./profile";

describe("normalizeDisplayName", () => {
  it("trims surrounding whitespace", () => {
    expect(normalizeDisplayName("  Ada  ")).toEqual({ ok: true, value: "Ada" });
  });

  it("treats empty and whitespace-only names as no name", () => {
    expect(normalizeDisplayName("")).toEqual({ ok: true, value: null });
    expect(normalizeDisplayName("   \n\t ")).toEqual({ ok: true, value: null });
  });

  it("accepts a name of exactly the maximum length", () => {
    const name = "a".repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(normalizeDisplayName(name)).toEqual({ ok: true, value: name });
  });

  it("rejects a name over the maximum length", () => {
    expect(normalizeDisplayName("a".repeat(MAX_DISPLAY_NAME_LENGTH + 1))).toEqual({
      ok: false,
      error: "Keep it to 40 characters or fewer.",
    });
  });

  it("measures length after trimming", () => {
    const name = "a".repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(normalizeDisplayName(`  ${name}  `)).toEqual({ ok: true, value: name });
  });
});
