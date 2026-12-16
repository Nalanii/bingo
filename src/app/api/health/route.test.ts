// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// The real module initializes the Firebase Admin SDK on import, so stub it.
vi.mock("@/lib/firebase/admin", () => ({}));

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/health", () => {
  it("returns ok with the deployed commit SHA", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc1234");

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", commit: "abc1234" });
  });

  it("returns a null commit when the SHA is not set", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", undefined);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", commit: null });
  });

  it("is never cached", async () => {
    const res = await GET();

    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("when the Admin SDK module fails to load", () => {
  afterEach(() => {
    vi.doUnmock("@/lib/firebase/admin");
    vi.resetModules();
  });

  it("fails to load the route, so the deploy reads as unhealthy", async () => {
    vi.resetModules();
    vi.doMock("@/lib/firebase/admin", () => {
      throw new Error("load failed");
    });

    await expect(import("./route")).rejects.toThrow();
  });
});
