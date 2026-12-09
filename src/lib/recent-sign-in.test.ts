import { describe, expect, it } from "vitest";
import { RECENT_SIGN_IN_MAX_AGE_MS, isRecentSignIn } from "./recent-sign-in";

const NOW_MS = 1_800_000_000_000;
const nowSeconds = NOW_MS / 1000;

describe("isRecentSignIn", () => {
  it("accepts a sign-in that just happened", () => {
    expect(isRecentSignIn(nowSeconds, NOW_MS)).toBe(true);
  });

  it("accepts a sign-in exactly at the limit", () => {
    expect(isRecentSignIn(nowSeconds - RECENT_SIGN_IN_MAX_AGE_MS / 1000, NOW_MS)).toBe(true);
  });

  it("rejects a sign-in one second past the limit", () => {
    expect(isRecentSignIn(nowSeconds - RECENT_SIGN_IN_MAX_AGE_MS / 1000 - 1, NOW_MS)).toBe(false);
  });

  it("rejects a non-finite sign-in time", () => {
    expect(isRecentSignIn(Number.NaN, NOW_MS)).toBe(false);
  });
});
