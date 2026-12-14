// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { cookieStore, calls, RedirectError } = vi.hoisted(() => {
  const calls: string[] = [];
  // Like the real redirect(), the mock throws so nothing after it runs.
  class RedirectError extends Error {}
  return {
    calls,
    RedirectError,
    cookieStore: { delete: vi.fn((name: string) => void calls.push(`cookie:delete:${name}`)) },
  };
});

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(
    (path: string, type?: string) => void calls.push(`revalidate:${path}:${type}`),
  ),
}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => cookieStore) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    calls.push(`redirect:${url}`);
    throw new RedirectError(url);
  }),
}));
// The real module initializes the Firebase Admin SDK on import, so stub it.
vi.mock("@/lib/auth", () => ({
  getUserCheckingRevocation: vi.fn(),
  SESSION_COOKIE_NAME: "session",
}));
vi.mock("@/lib/firestore/account", () => ({ deleteAccount: vi.fn() }));

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import { deleteAccount } from "@/lib/firestore/account";
import { deleteAccountAction } from "./account-actions";

const NOW_MS = 1_800_000_000_000;
const NOW_SECONDS = NOW_MS / 1000;
const ME = "user-1";

function signedIn(authTime: number) {
  vi.mocked(getUserCheckingRevocation).mockResolvedValue({
    uid: ME,
    email: "a@example.com",
    authTime,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW_MS);
  vi.mocked(deleteAccount).mockResolvedValue(undefined);
  calls.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("deleteAccountAction", () => {
  it("asks a signed-out caller to sign in again", async () => {
    // E.g. a retry after an earlier run revoked the session but failed to
    // delete the Auth user: signing in again is the way forward.
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);

    expect(await deleteAccountAction("DELETE")).toEqual({
      ok: false,
      needsReauth: true,
      error: "Sign in again to delete your account.",
    });
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(["", "delete", "DELET", "nope"])("refuses the confirmation %j", async (word) => {
    signedIn(NOW_SECONDS);

    expect(await deleteAccountAction(word)).toEqual({
      ok: false,
      needsReauth: false,
      error: "Type DELETE to confirm.",
    });
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it.each([undefined, null, 42, { trim: () => "DELETE" }, ["DELETE"]])(
    "refuses the non-string confirmation %j without deleting",
    async (input) => {
      signedIn(NOW_SECONDS);

      expect(await deleteAccountAction(input as unknown as string)).toEqual({
        ok: false,
        needsReauth: false,
        error: "Type DELETE to confirm.",
      });
      expect(deleteAccount).not.toHaveBeenCalled();
    },
  );

  it("accepts the confirmation with surrounding whitespace", async () => {
    signedIn(NOW_SECONDS);

    await expect(deleteAccountAction(" DELETE ")).rejects.toBeInstanceOf(RedirectError);
    expect(deleteAccount).toHaveBeenCalledWith(ME);
  });

  it("asks for a fresh sign-in when the last one is stale", async () => {
    signedIn(NOW_SECONDS - 5 * 60 - 1);

    expect(await deleteAccountAction("DELETE")).toEqual({
      ok: false,
      needsReauth: true,
      error: "For your safety, sign in again to delete your account.",
    });
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("deletes the account, clears the session, revalidates, then redirects home", async () => {
    signedIn(NOW_SECONDS - 60);

    await expect(deleteAccountAction("DELETE")).rejects.toBeInstanceOf(RedirectError);
    expect(deleteAccount).toHaveBeenCalledWith(ME);
    expect(cookieStore.delete).toHaveBeenCalledWith("session");
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(redirect).toHaveBeenCalledWith("/?deleted=1");
    expect(calls).toEqual(["cookie:delete:session", "revalidate:/:layout", "redirect:/?deleted=1"]);
  });

  it("returns a friendly error and keeps the session when deletion fails", async () => {
    signedIn(NOW_SECONDS);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(deleteAccount).mockRejectedValue(new Error("boom"));

    expect(await deleteAccountAction("DELETE")).toEqual({
      ok: false,
      needsReauth: false,
      error:
        "We couldn't finish deleting your account. Try again — anything already removed stays removed.",
    });
    expect(cookieStore.delete).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
