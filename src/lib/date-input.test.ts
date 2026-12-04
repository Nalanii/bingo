import { describe, expect, it } from "vitest";
import {
  dateInputValueToCompletedAt,
  dateInputValueToIso,
  isoToDateInputValue,
  isValidDateInputValue,
  todayDateInputValue,
} from "./date-input";

const now = new Date(2026, 11, 3, 15, 30); // Dec 3 2026, 3:30pm local

describe("todayDateInputValue", () => {
  it("uses the local calendar date", () => {
    expect(todayDateInputValue(now)).toBe("2026-12-03");
  });

  it("zero-pads single-digit months and days", () => {
    expect(todayDateInputValue(new Date(2026, 0, 5, 9))).toBe("2026-01-05");
  });
});

describe("dateInputValueToCompletedAt", () => {
  it("keeps the current time for today", () => {
    expect(dateInputValueToCompletedAt("2026-12-03", now)).toBe(now.toISOString());
  });

  it("uses local midnight for a past day", () => {
    expect(dateInputValueToCompletedAt("2026-11-28", now)).toBe(
      new Date(2026, 10, 28).toISOString(),
    );
  });
});

describe("isoToDateInputValue / dateInputValueToIso", () => {
  it("round-trips a local date", () => {
    const iso = dateInputValueToIso("2026-02-14");
    expect(iso).toBe(new Date(2026, 1, 14).toISOString());
    expect(isoToDateInputValue(iso)).toBe("2026-02-14");
  });
});

describe("isValidDateInputValue", () => {
  it("rejects empty and partial values", () => {
    expect(isValidDateInputValue("")).toBe(false);
    expect(isValidDateInputValue("2026-12")).toBe(false);
    expect(isValidDateInputValue("2026-12-03")).toBe(true);
  });

  it("rejects values that aren't real dates", () => {
    expect(isValidDateInputValue("2026-13-40")).toBe(false);
    expect(isValidDateInputValue("not-a-date")).toBe(false);
  });
});
