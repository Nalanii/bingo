import { describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/storage", () => ({ getStorage: () => ({ bucket: () => ({}) }) }));
vi.mock("sharp", () => ({ default: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ adminApp: {} }));

import { completionPhotoPath } from "./storage";

describe("completionPhotoPath", () => {
  it("nests the photo under its card and completion with the type's extension", () => {
    expect(completionPhotoPath("card1", "comp1", "image/png")).toMatch(/^completion-photos\/card1\/comp1-[0-9a-z]+\.png$/);
  });

  it("returns a different path for each upload so a replacement is never served from a stale cache", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const first = completionPhotoPath("card1", "comp1", "image/png");
      vi.setSystemTime(new Date("2026-01-01T00:00:01Z"));
      const second = completionPhotoPath("card1", "comp1", "image/png");

      expect(second).not.toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });
});
