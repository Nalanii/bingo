// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signInWithPopup = vi.fn();
const signOut = vi.fn();
const establishServerSession = vi.fn();
const push = vi.fn();
const refresh = vi.fn();

vi.mock("firebase/auth", () => ({
  signInWithPopup: (...args: unknown[]) => signInWithPopup(...args),
  signOut: (...args: unknown[]) => signOut(...args),
}));
vi.mock("@/lib/firebase/client", () => ({
  auth: { name: "mock-auth" },
  googleProvider: { name: "mock-provider" },
}));
vi.mock("@/lib/firebase/session-client", () => ({
  establishServerSession: (...args: unknown[]) => establishServerSession(...args),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

import { GoogleSignInButton } from "./google-sign-in-button";

const USER = { uid: "u1", email: "player@gmail.com", delete: vi.fn() };

describe("GoogleSignInButton", () => {
  beforeEach(() => {
    for (const fn of [
      signInWithPopup,
      signOut,
      establishServerSession,
      push,
      refresh,
      USER.delete,
    ]) {
      fn.mockReset();
    }
    signInWithPopup.mockResolvedValue({ user: USER });
    signOut.mockResolvedValue(undefined);
    USER.delete.mockResolvedValue(undefined);
    establishServerSession.mockResolvedValue({ status: "signedIn" });
    window.history.replaceState(null, "", "/sign-in");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("establishes the session and navigates to the safe next destination", async () => {
    window.history.replaceState(
      null,
      "",
      `/sign-in?next=${encodeURIComponent("/dashboard/friends")}`,
    );
    render(<GoogleSignInButton />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/friends"));
    expect(establishServerSession).toHaveBeenCalledTimes(1);
    expect(establishServerSession).toHaveBeenCalledWith(USER);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    // An existing account signs straight in: no new-account prompt.
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  describe("when the Google account has no Bingoal account yet", () => {
    beforeEach(() => {
      window.history.replaceState(
        null,
        "",
        `/sign-in?next=${encodeURIComponent("/dashboard/friends")}`,
      );
      establishServerSession.mockImplementation(
        async (_user: unknown, options?: { createAccount?: boolean }) =>
          options?.createAccount
            ? { status: "signedIn" }
            : { status: "needsAccount", email: "player@gmail.com" },
      );
    });

    it("shows a focused prompt naming the email, and creates nothing yet", async () => {
      const onConfirmingChange = vi.fn();
      render(<GoogleSignInButton onConfirmingChange={onConfirmingChange} />);

      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

      const prompt = await screen.findByRole("alertdialog", { name: /New here\?/ });
      expect(prompt).toHaveAccessibleDescription(
        /There's no Bingoal account for player@gmail\.com yet\./,
      );
      // The prompt focuses itself in an effect, which can run just after it renders.
      await waitFor(() => expect(prompt).toHaveFocus());
      expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
      expect(establishServerSession).toHaveBeenCalledTimes(1);
      expect(establishServerSession).toHaveBeenCalledWith(USER);
      expect(onConfirmingChange).toHaveBeenLastCalledWith(true);
      expect(push).not.toHaveBeenCalled();
    });

    it("creates the account on confirm, then navigates to next", async () => {
      render(<GoogleSignInButton />);
      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

      fireEvent.click(await screen.findByRole("button", { name: "Create my account" }));

      await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/friends"));
      expect(establishServerSession).toHaveBeenLastCalledWith(USER, { createAccount: true });
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(USER.delete).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it("on cancel deletes the new Auth user, signs out, and returns to sign-in keeping next", async () => {
      const onConfirmingChange = vi.fn();
      render(<GoogleSignInButton onConfirmingChange={onConfirmingChange} />);
      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

      fireEvent.click(
        await screen.findByRole("button", { name: "Cancel, use a different account" }),
      );

      await waitFor(() =>
        expect(push).toHaveBeenCalledWith(
          `/sign-in?next=${encodeURIComponent("/dashboard/friends")}`,
        ),
      );
      expect(USER.delete).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalledWith({ name: "mock-auth" });
      expect(USER.delete.mock.invocationCallOrder[0]).toBeLessThan(
        signOut.mock.invocationCallOrder[0],
      );
      // Only the first, no-create request ever reached the server.
      expect(establishServerSession).toHaveBeenCalledTimes(1);
      expect(refresh).not.toHaveBeenCalled();
      expect(onConfirmingChange).toHaveBeenLastCalledWith(false);
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveFocus();
    });
  });

  it("falls back to the default destination for an unsafe next", async () => {
    window.history.replaceState(
      null,
      "",
      `/sign-in?next=${encodeURIComponent("https://evil.example/")}`,
    );
    render(<GoogleSignInButton />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });

  it("points an email-link user back to the email option on an account collision", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signInWithPopup.mockRejectedValue({ code: "auth/account-exists-with-different-credential" });
    render(<GoogleSignInButton />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You've signed in with an email link before — use the email option to get back in.",
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });

  it.each(["auth/popup-closed-by-user", "auth/cancelled-popup-request"])(
    "stays silent when the popup is dismissed (%s)",
    async (code) => {
      signInWithPopup.mockRejectedValue({ code });
      render(<GoogleSignInButton />);

      fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled(),
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(push).not.toHaveBeenCalled();
    },
  );

  it("shows a generic alert for other failures and logs them", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    signInWithPopup.mockRejectedValue(new Error("network"));
    render(<GoogleSignInButton />);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Google sign-in didn't work. Please try again.",
    );
    expect(consoleError).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
