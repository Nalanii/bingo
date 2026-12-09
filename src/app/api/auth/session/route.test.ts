// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { cookieStore, adminAuth } = vi.hoisted(() => ({
  cookieStore: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
  adminAuth: {
    verifyIdToken: vi.fn(),
    createSessionCookie: vi.fn(),
    verifySessionCookie: vi.fn(),
    revokeRefreshTokens: vi.fn(),
  },
}));

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => cookieStore) }));
// The real module initializes the Firebase Admin SDK on import, so stub it.
vi.mock("@/lib/firebase/admin", () => ({ adminAuth }));
vi.mock("@/lib/firestore/profiles", () => ({ profileExists: vi.fn(), upsertProfile: vi.fn() }));

import { profileExists, upsertProfile } from "@/lib/firestore/profiles";
import { POST } from "./route";

const CLAIMS = {
  uid: "u1",
  email: "player@example.com",
  name: "Player One",
  picture: "https://example.com/p.png",
};

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  adminAuth.verifyIdToken.mockResolvedValue(CLAIMS);
  adminAuth.createSessionCookie.mockResolvedValue("session-cookie");
  vi.mocked(upsertProfile).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/auth/session", () => {
  it("signs an existing account straight in: profile refreshed, cookie set", async () => {
    vi.mocked(profileExists).mockResolvedValue(true);

    const response = await post({ idToken: "token" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(profileExists).toHaveBeenCalledWith("u1");
    expect(upsertProfile).toHaveBeenCalledWith({
      uid: "u1",
      email: "player@example.com",
      displayName: "Player One",
      avatarUrl: "https://example.com/p.png",
    });
    expect(cookieStore.set).toHaveBeenCalledWith(
      "session",
      "session-cookie",
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: "lax", path: "/" }),
    );
  });

  it("asks before creating a new account: no profile written, no cookie set", async () => {
    vi.mocked(profileExists).mockResolvedValue(false);

    const response = await post({ idToken: "token" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ needsAccount: true, email: "player@example.com" });
    expect(upsertProfile).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("reports a null email when the token has none", async () => {
    vi.mocked(profileExists).mockResolvedValue(false);
    adminAuth.verifyIdToken.mockResolvedValue({ uid: "u1" });

    const response = await post({ idToken: "token" });

    expect(await response.json()).toEqual({ needsAccount: true, email: null });
  });

  it("creates the account once confirmed with createAccount: true", async () => {
    vi.mocked(profileExists).mockResolvedValue(false);

    const response = await post({ idToken: "token", createAccount: true });

    expect(await response.json()).toEqual({ ok: true });
    expect(upsertProfile).toHaveBeenCalledWith(expect.objectContaining({ uid: "u1" }));
    expect(cookieStore.set).toHaveBeenCalledWith("session", "session-cookie", expect.any(Object));
  });

  it.each(["true", 1, "yes"])("only treats a literal true as createAccount (%j)", async (value) => {
    vi.mocked(profileExists).mockResolvedValue(false);

    const response = await post({ idToken: "token", createAccount: value });

    expect(await response.json()).toEqual({ needsAccount: true, email: "player@example.com" });
    expect(upsertProfile).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("rejects an invalid token before looking at the profile", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    adminAuth.verifyIdToken.mockRejectedValue(new Error("bad token"));

    const response = await post({ idToken: "token", createAccount: true });

    expect(response.status).toBe(401);
    expect(profileExists).not.toHaveBeenCalled();
    expect(upsertProfile).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it.each([
    ["a missing idToken", {}, "Missing idToken"],
    ["a non-string idToken", { idToken: 42 }, "Missing idToken"],
    ["malformed JSON", "{nope", "Invalid JSON body"],
    ["a null body", "null", "Invalid JSON body"],
  ])("returns 400 for %s", async (_label, body, error) => {
    const response = await post(body);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(adminAuth.verifyIdToken).not.toHaveBeenCalled();
  });
});
