import type { User } from "firebase/auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { establishServerSession } from "./session-client";

const USER = { getIdToken: vi.fn(async () => "token") } as unknown as User;
const fetchMock = vi.fn();

function respond(body: unknown, ok = true) {
  fetchMock.mockResolvedValue({ ok, json: async () => body });
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function sentBody() {
  return JSON.parse(fetchMock.mock.calls[0][1].body as string);
}

describe("establishServerSession", () => {
  it("posts only the ID token by default and reports a sign-in", async () => {
    respond({ ok: true });

    await expect(establishServerSession(USER)).resolves.toEqual({ status: "signedIn" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/session",
      expect.objectContaining({ method: "POST" }),
    );
    expect(sentBody()).toEqual({ idToken: "token" });
  });

  it("asks the server to create the account when told to", async () => {
    respond({ ok: true });

    await establishServerSession(USER, { createAccount: true });

    expect(sentBody()).toEqual({ idToken: "token", createAccount: true });
  });

  it("passes on a needsAccount answer with its email", async () => {
    respond({ needsAccount: true, email: "player@example.com" });

    await expect(establishServerSession(USER)).resolves.toEqual({
      status: "needsAccount",
      email: "player@example.com",
    });
  });

  it("reports a missing email as null", async () => {
    respond({ needsAccount: true });

    await expect(establishServerSession(USER)).resolves.toEqual({
      status: "needsAccount",
      email: null,
    });
  });

  it("throws when the server refuses", async () => {
    respond({ error: "Invalid or expired idToken" }, false);

    await expect(establishServerSession(USER)).rejects.toThrow("Failed to establish session");
  });
});
