import { describe, expect, it } from "vitest";
import { safeRedirectPath, signInPathFor } from "./redirect";

describe("signInPathFor", () => {
  it("drops the default destination", () => {
    expect(signInPathFor("/dashboard")).toBe("/sign-in");
    expect(signInPathFor(null)).toBe("/sign-in");
  });

  it("keeps a non-default destination as an encoded next param", () => {
    expect(signInPathFor("/dashboard/friends/add/ABCD2345")).toBe(
      `/sign-in?next=${encodeURIComponent("/dashboard/friends/add/ABCD2345")}`,
    );
  });

  it("never carries an unsafe destination", () => {
    expect(signInPathFor("https://evil.example/")).toBe("/sign-in");
  });
});

describe("safeRedirectPath", () => {
  it("honors paths inside the signed-in area", () => {
    expect(safeRedirectPath("/dashboard")).toBe("/dashboard");
    expect(safeRedirectPath("/dashboard/friends/add/ABCD2345")).toBe(
      "/dashboard/friends/add/ABCD2345",
    );
    expect(safeRedirectPath("/dashboard?tab=1")).toBe("/dashboard?tab=1");
  });

  it("falls back to the dashboard when there's nothing to honor", () => {
    expect(safeRedirectPath(null)).toBe("/dashboard");
    expect(safeRedirectPath(undefined)).toBe("/dashboard");
    expect(safeRedirectPath("")).toBe("/dashboard");
  });

  it("refuses anything that could leave the signed-in area or the site", () => {
    expect(safeRedirectPath("https://evil.example/dashboard")).toBe("/dashboard");
    expect(safeRedirectPath("//evil.example/dashboard")).toBe("/dashboard");
    expect(safeRedirectPath("/\\evil.example")).toBe("/dashboard");
    expect(safeRedirectPath("/dashboard\\..\\evil")).toBe("/dashboard");
    expect(safeRedirectPath("/dashboardevil")).toBe("/dashboard");
    expect(safeRedirectPath("/")).toBe("/dashboard");
  });
});
