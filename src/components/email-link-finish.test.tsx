// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const isSignInWithEmailLink = vi.fn();
const signInWithEmailLink = vi.fn();
const signOut = vi.fn();
const establishServerSession = vi.fn();
const replace = vi.fn();
const refresh = vi.fn();

vi.mock("firebase/auth", () => ({
  isSignInWithEmailLink: (...args: unknown[]) => isSignInWithEmailLink(...args),
  signInWithEmailLink: (...args: unknown[]) => signInWithEmailLink(...args),
  signOut: (...args: unknown[]) => signOut(...args),
}));
vi.mock("@/lib/firebase/client", () => ({ auth: { name: "mock-auth" } }));
vi.mock("@/lib/firebase/session-client", () => ({
  establishServerSession: (...args: unknown[]) => establishServerSession(...args),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

import { EMAIL_FOR_SIGN_IN_KEY } from "@/lib/email-link";
import { EmailLinkFinish } from "./email-link-finish";

const USER = { uid: "u1", email: "player@example.com", delete: vi.fn() };

describe("EmailLinkFinish", () => {
  beforeEach(() => {
    for (const fn of [
      isSignInWithEmailLink,
      signInWithEmailLink,
      signOut,
      establishServerSession,
      replace,
      refresh,
      USER.delete,
    ]) {
      fn.mockReset();
    }
    isSignInWithEmailLink.mockReturnValue(true);
    signInWithEmailLink.mockResolvedValue({ user: USER });
    establishServerSession.mockResolvedValue({ status: "signedIn" });
    signOut.mockResolvedValue(undefined);
    USER.delete.mockResolvedValue(undefined);
    // Node's experimental localStorage shadows jsdom's; use an in-memory stand-in.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    });
    window.history.replaceState(null, "", "/sign-in/finish?apiKey=k&oobCode=c");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows the invalid state with a link back when the URL is not a sign-in link", async () => {
    isSignInWithEmailLink.mockReturnValue(false);
    render(<EmailLinkFinish />);

    expect(
      await screen.findByText("This sign-in link is invalid or has already been used."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a new link" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
    expect(signInWithEmailLink).not.toHaveBeenCalled();
  });

  it("signs in with the stored email, establishes the session, clears storage and redirects", async () => {
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    window.history.replaceState(
      null,
      "",
      `/sign-in/finish?next=${encodeURIComponent("/dashboard/friends")}&oobCode=c`,
    );
    render(<EmailLinkFinish />);

    expect(screen.getByRole("status")).toHaveTextContent("Signing you in…");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard/friends"));
    expect(signInWithEmailLink).toHaveBeenCalledWith(
      { name: "mock-auth" },
      "player@example.com",
      window.location.href,
    );
    expect(establishServerSession).toHaveBeenCalledTimes(1);
    expect(establishServerSession).toHaveBeenCalledWith(USER);
    expect(window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY)).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    // An existing account signs straight in: no new-account prompt.
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  describe("when the email has no Bingoal account yet", () => {
    beforeEach(() => {
      window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
      window.history.replaceState(
        null,
        "",
        `/sign-in/finish?next=${encodeURIComponent("/dashboard/friends")}&oobCode=c`,
      );
      establishServerSession.mockImplementation(
        async (_user: unknown, options?: { createAccount?: boolean }) =>
          options?.createAccount
            ? { status: "signedIn" }
            : { status: "needsAccount", email: "player@example.com" },
      );
    });

    it("shows a focused prompt naming the email instead of redirecting", async () => {
      render(<EmailLinkFinish />);

      const prompt = await screen.findByRole("alertdialog", { name: /New here\?/ });
      expect(prompt).toHaveAccessibleDescription(
        /There's no Bingoal account for player@example\.com yet\./,
      );
      // The prompt focuses itself in an effect, which can run just after it renders.
      await waitFor(() => expect(prompt).toHaveFocus());
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      expect(establishServerSession).toHaveBeenCalledTimes(1);
      expect(establishServerSession).toHaveBeenCalledWith(USER);
      expect(replace).not.toHaveBeenCalled();
    });

    it("creates the account on confirm, then clears storage and redirects to next", async () => {
      render(<EmailLinkFinish />);

      fireEvent.click(await screen.findByRole("button", { name: "Create my account" }));

      await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard/friends"));
      expect(establishServerSession).toHaveBeenLastCalledWith(USER, { createAccount: true });
      expect(signInWithEmailLink).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY)).toBeNull();
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(USER.delete).not.toHaveBeenCalled();
    });

    it("on cancel deletes the new Auth user, signs out, and returns to sign-in keeping next", async () => {
      render(<EmailLinkFinish />);

      fireEvent.click(
        await screen.findByRole("button", { name: "Cancel, use a different account" }),
      );

      await waitFor(() =>
        expect(replace).toHaveBeenCalledWith(
          `/sign-in?next=${encodeURIComponent("/dashboard/friends")}`,
        ),
      );
      expect(USER.delete).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalledWith({ name: "mock-auth" });
      // Only the first, no-create request ever reached the server.
      expect(establishServerSession).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY)).toBeNull();
      expect(refresh).not.toHaveBeenCalled();
    });

    it("also asks after the email is typed on a different device", async () => {
      window.localStorage.clear();
      render(<EmailLinkFinish />);

      fireEvent.change(await screen.findByLabelText("Email"), {
        target: { value: "player@example.com" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Finish signing in" }));

      expect(await screen.findByRole("alertdialog")).toHaveAccessibleDescription(
        /player@example\.com/,
      );
      expect(replace).not.toHaveBeenCalled();
    });
  });

  it("falls back to the default destination for an unsafe next param", async () => {
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    window.history.replaceState(
      null,
      "",
      `/sign-in/finish?next=${encodeURIComponent("https://evil.example/")}&oobCode=c`,
    );
    render(<EmailLinkFinish />);

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith("/dashboard");
  });

  it("prompts for the email when none is stored, then signs in with the normalized value", async () => {
    render(<EmailLinkFinish />);

    expect(await screen.findByText(/opened this link on a different device/)).toBeInTheDocument();
    expect(signInWithEmailLink).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "  Player@Example.COM " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Finish signing in" }));

    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(signInWithEmailLink).toHaveBeenCalledWith(
      { name: "mock-auth" },
      "player@example.com",
      window.location.href,
    );
    expect(establishServerSession).toHaveBeenCalledWith(USER);
  });

  it("shows an inline error for an implausible typed email", async () => {
    render(<EmailLinkFinish />);
    await screen.findByLabelText("Email");

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Finish signing in" }));

    expect(screen.getByRole("alert")).toHaveTextContent("That doesn't look like an email address.");
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-describedby",
      "email-link-finish-error",
    );
    expect(signInWithEmailLink).not.toHaveBeenCalled();
  });

  it.each(["auth/invalid-action-code", "auth/expired-action-code"])(
    "shows the expired message with a new-link button for %s",
    async (code) => {
      window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
      signInWithEmailLink.mockRejectedValue({ code });
      render(<EmailLinkFinish />);

      expect(
        await screen.findByText("This sign-in link has expired or was already used."),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Get a new link" })).toHaveAttribute(
        "href",
        "/sign-in",
      );
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it("returns to the email prompt with an error when the email doesn't match", async () => {
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "other@example.com");
    signInWithEmailLink.mockRejectedValue({ code: "auth/invalid-email" });
    render(<EmailLinkFinish />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That email doesn't match the link.");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
    expect(screen.getByLabelText("Email")).toHaveValue("other@example.com");
    expect(
      screen.getByText("Confirm the email address this link was sent to."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/different device/)).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps the new-link destination from the finish URL's next param", async () => {
    isSignInWithEmailLink.mockReturnValue(false);
    window.history.replaceState(
      null,
      "",
      `/sign-in/finish?next=${encodeURIComponent("/dashboard/friends/add/ABCD2345")}&oobCode=c`,
    );
    render(<EmailLinkFinish />);

    expect(await screen.findByRole("link", { name: "Get a new link" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent("/dashboard/friends/add/ABCD2345")}`,
    );
  });

  it("keeps the new-link destination after a failed sign-in", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    window.history.replaceState(
      null,
      "",
      `/sign-in/finish?next=${encodeURIComponent("/dashboard/friends")}&oobCode=c`,
    );
    signInWithEmailLink.mockRejectedValue(new Error("network"));
    render(<EmailLinkFinish />);

    expect(await screen.findByRole("link", { name: "Get a new link" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent("/dashboard/friends")}`,
    );
  });

  it("shows a generic alert for unexpected errors and Try again re-runs the sign-in", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    signInWithEmailLink.mockRejectedValueOnce(new Error("network"));
    render(<EmailLinkFinish />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't finish signing you in. Please try again.",
    );
    expect(consoleError).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Get a new link" })).toHaveAttribute(
      "href",
      "/sign-in",
    );

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
    expect(signInWithEmailLink).toHaveBeenCalledTimes(2);
  });

  it("retries only the session step when it fails after the link was consumed", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    window.history.replaceState(
      null,
      "",
      `/sign-in/finish?next=${encodeURIComponent("/dashboard/friends")}&oobCode=c`,
    );
    establishServerSession.mockRejectedValueOnce(new Error("session"));
    render(<EmailLinkFinish />);

    await screen.findByRole("alert");
    expect(consoleError).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard/friends"));
    expect(signInWithEmailLink).toHaveBeenCalledTimes(1);
    expect(establishServerSession).toHaveBeenCalledTimes(2);
  });

  it("consumes the link only once under React Strict Mode", async () => {
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    render(
      <StrictMode>
        <EmailLinkFinish />
      </StrictMode>,
    );

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(signInWithEmailLink).toHaveBeenCalledTimes(1);
  });

  it("keeps the stored email when sign-in fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    signInWithEmailLink.mockRejectedValue(new Error("network"));
    render(<EmailLinkFinish />);

    await screen.findByRole("alert");
    expect(window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY)).toBe("player@example.com");
  });

  it("navigates with replace before refresh", async () => {
    window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, "player@example.com");
    render(<EmailLinkFinish />);

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(replace.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]);
  });

  it("treats a failing localStorage read as no stored email", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });
    render(<EmailLinkFinish />);

    expect(await screen.findByLabelText("Email")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "player@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Finish signing in" }));

    // A throwing removeItem must not block the redirect.
    await waitFor(() => expect(replace).toHaveBeenCalled());
  });
});
