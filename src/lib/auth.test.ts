// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { cookieStore, adminAuth } = vi.hoisted(() => ({
  cookieStore: { get: vi.fn() },
  adminAuth: { verifySessionCookie: vi.fn() },
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => cookieStore) }));
vi.mock("@/lib/firebase/admin", () => ({ adminAuth }));

import { getUser, getUserCheckingRevocation } from "./auth";

const CLAIMS = { uid: "u1", email: "a@example.com", auth_time: 1700000000 };
const USER = { uid: "u1", email: "a@example.com", authTime: 1700000000 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  cookieStore.get.mockReturnValue({ value: "session-cookie" });
  adminAuth.verifySessionCookie.mockResolvedValue(CLAIMS);
});

describe("getUser", () => {
  it("verifies locally, without the revocation check", async () => {
    await expect(getUser()).resolves.toEqual(USER);
    expect(adminAuth.verifySessionCookie).toHaveBeenCalledWith("session-cookie");
  });

  it("returns null with no session cookie", async () => {
    cookieStore.get.mockReturnValue(undefined);
    await expect(getUser()).resolves.toBeNull();
    expect(adminAuth.verifySessionCookie).not.toHaveBeenCalled();
  });

  it("returns null when verification throws", async () => {
    adminAuth.verifySessionCookie.mockRejectedValue(new Error("expired"));
    await expect(getUser()).resolves.toBeNull();
  });
});

describe("getUserCheckingRevocation", () => {
  it("verifies with the revocation check", async () => {
    await expect(getUserCheckingRevocation()).resolves.toEqual(USER);
    expect(adminAuth.verifySessionCookie).toHaveBeenCalledWith("session-cookie", true);
  });

  it("returns null with no session cookie", async () => {
    cookieStore.get.mockReturnValue(undefined);
    await expect(getUserCheckingRevocation()).resolves.toBeNull();
    expect(adminAuth.verifySessionCookie).not.toHaveBeenCalled();
  });

  it("returns null when verification throws, such as a revoked session", async () => {
    adminAuth.verifySessionCookie.mockRejectedValue(new Error("revoked"));
    await expect(getUserCheckingRevocation()).resolves.toBeNull();
  });
});
