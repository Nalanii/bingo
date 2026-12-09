// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signInWithPopup = vi.fn();
const establishServerSession = vi.fn();
const push = vi.fn();
const refresh = vi.fn();

vi.mock("firebase/auth", () => ({
  signInWithPopup: (...args: unknown[]) => signInWithPopup(...args),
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

const USER = { uid: "u1" };

describe("GoogleSignInButton", () => {
  beforeEach(() => {
    for (const fn of [signInWithPopup, establishServerSession, push, refresh]) fn.mockReset();
    signInWithPopup.mockResolvedValue({ user: USER });
    establishServerSession.mockResolvedValue(undefined);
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
    expect(establishServerSession).toHaveBeenCalledWith(USER);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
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
