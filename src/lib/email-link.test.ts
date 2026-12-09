import { describe, expect, it } from "vitest";
import {
  EMAIL_FOR_SIGN_IN_KEY,
  EMAIL_LINK_FINISH_PATH,
  buildEmailLinkContinueUrl,
  isPlausibleEmail,
  normalizeEmail,
  readNextFromFinishUrl,
} from "./email-link";

const ORIGIN = "https://bingo.example";

describe("constants", () => {
  it("exposes the storage key and finish path", () => {
    expect(EMAIL_FOR_SIGN_IN_KEY).toBe("bingoal.emailForSignIn");
    expect(EMAIL_LINK_FINISH_PATH).toBe("/sign-in/finish");
  });
});

describe("buildEmailLinkContinueUrl", () => {
  it("omits next when it is the default", () => {
    expect(buildEmailLinkContinueUrl(ORIGIN, null)).toBe(`${ORIGIN}/sign-in/finish`);
    expect(buildEmailLinkContinueUrl(ORIGIN, undefined)).toBe(`${ORIGIN}/sign-in/finish`);
    expect(buildEmailLinkContinueUrl(ORIGIN, "/dashboard")).toBe(`${ORIGIN}/sign-in/finish`);
  });

  it("carries a non-default next, encoded", () => {
    expect(buildEmailLinkContinueUrl(ORIGIN, "/dashboard/friends/add/ABCD2345")).toBe(
      `${ORIGIN}/sign-in/finish?next=${encodeURIComponent("/dashboard/friends/add/ABCD2345")}`,
    );
  });

  it("collapses an off-site next to the default", () => {
    expect(buildEmailLinkContinueUrl(ORIGIN, "https://evil.example")).toBe(
      `${ORIGIN}/sign-in/finish`,
    );
  });

  it("round-trips a next through readNextFromFinishUrl", () => {
    const url = buildEmailLinkContinueUrl(ORIGIN, "/dashboard/friends/add/ABCD2345");
    expect(readNextFromFinishUrl(url)).toBe("/dashboard/friends/add/ABCD2345");
  });
});

describe("readNextFromFinishUrl", () => {
  it("reads a direct next param", () => {
    expect(readNextFromFinishUrl(`${ORIGIN}/sign-in/finish?next=%2Fdashboard%2Ffriends`)).toBe(
      "/dashboard/friends",
    );
  });

  it("defaults when next is absent or unsafe", () => {
    expect(readNextFromFinishUrl(`${ORIGIN}/sign-in/finish`)).toBe("/dashboard");
    expect(readNextFromFinishUrl(`${ORIGIN}/sign-in/finish?next=https%3A%2F%2Fevil.example`)).toBe(
      "/dashboard",
    );
  });

  it("falls back to next inside continueUrl", () => {
    const continueUrl = encodeURIComponent(
      `${ORIGIN}/sign-in/finish?next=${encodeURIComponent("/dashboard/friends/add/ABCD2345")}`,
    );
    expect(readNextFromFinishUrl(`${ORIGIN}/sign-in/finish?continueUrl=${continueUrl}`)).toBe(
      "/dashboard/friends/add/ABCD2345",
    );
  });

  it("defaults when the next nested in continueUrl is unsafe", () => {
    const continueUrl = encodeURIComponent(
      `${ORIGIN}/sign-in/finish?next=${encodeURIComponent("https://evil.example/")}`,
    );
    expect(readNextFromFinishUrl(`${ORIGIN}/sign-in/finish?continueUrl=${continueUrl}`)).toBe(
      "/dashboard",
    );
  });

  it("defaults on a malformed continueUrl", () => {
    expect(readNextFromFinishUrl(`${ORIGIN}/sign-in/finish?continueUrl=not-a-url`)).toBe(
      "/dashboard",
    );
  });

  it("defaults on a malformed href", () => {
    expect(readNextFromFinishUrl("not a url")).toBe("/dashboard");
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Foo@Example.COM \n")).toBe("foo@example.com");
  });
});

describe("isPlausibleEmail", () => {
  it("accepts ordinary addresses, ignoring case and padding", () => {
    expect(isPlausibleEmail("a@b.co")).toBe(true);
    expect(isPlausibleEmail("  User+tag@Example.com ")).toBe(true);
  });

  it("rejects malformed input", () => {
    expect(isPlausibleEmail("")).toBe(false);
    expect(isPlausibleEmail("no-at-sign")).toBe(false);
    expect(isPlausibleEmail("a@b")).toBe(false);
    expect(isPlausibleEmail("a b@c.com")).toBe(false);
    expect(isPlausibleEmail("a@@b.com")).toBe(false);
  });
});
