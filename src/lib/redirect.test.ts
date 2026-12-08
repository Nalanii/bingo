import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "./redirect";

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
