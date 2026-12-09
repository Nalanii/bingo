// @vitest-environment jsdom
import { Component, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOut } from "firebase/auth";
import { unstable_rethrow } from "next/navigation";
import type { DeleteAccountResult } from "./account-actions";
import { DeleteAccountDialog } from "./delete-account-dialog";

const push = vi.fn();
const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh }),
  // Like the real one: rethrows Next's own control-flow errors, ignores the rest.
  unstable_rethrow: vi.fn((error: unknown) => {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
  }),
}));
vi.mock("firebase/auth", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ auth: {} }));
// The real action pulls in server-only modules; tests inject `deleteAccount` instead.
vi.mock("./account-actions", () => ({ deleteAccountAction: vi.fn() }));

const mockSignOut = vi.mocked(signOut);

const MINUTE_MS = 60 * 1000;
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** What a Server Action's promise rejects with in the client when the action redirects. */
function redirectError(url: string) {
  return Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};303;` });
}

/** Stands in for Next's RedirectBoundary: records whatever reaches it. */
class CatchBoundary extends Component<
  { onError: (error: unknown) => void; children: ReactNode },
  { caught: boolean }
> {
  state = { caught: false };
  static getDerivedStateFromError() {
    return { caught: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.caught ? <p>Caught by the boundary</p> : this.props.children;
  }
}

function renderDialog({
  cardCount = 1,
  friendCount = 2,
  signedInAt = nowSeconds(),
  clockOffsetMs,
  onClose = vi.fn(),
  deleteAccount = vi.fn<(confirmation: string) => Promise<DeleteAccountResult>>(),
  onBoundaryError,
}: {
  cardCount?: number | null;
  friendCount?: number | null;
  signedInAt?: number;
  clockOffsetMs?: number;
  onClose?: () => void;
  deleteAccount?: (confirmation: string) => Promise<DeleteAccountResult>;
  onBoundaryError?: (error: unknown) => void;
} = {}) {
  const dialog = (
    <DeleteAccountDialog
      cardCount={cardCount}
      friendCount={friendCount}
      signedInAt={signedInAt}
      clockOffsetMs={clockOffsetMs}
      onClose={onClose}
      deleteAccount={deleteAccount}
    />
  );
  render(
    onBoundaryError ? <CatchBoundary onError={onBoundaryError}>{dialog}</CatchBoundary> : dialog,
  );
  return { onClose, deleteAccount };
}

function typeConfirmation(value: string) {
  fireEvent.change(screen.getByLabelText(/to confirm/i), { target: { value } });
}

describe("DeleteAccountDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignOut.mockResolvedValue(undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists what goes, with correct plurals", () => {
    renderDialog({ cardCount: 1, friendCount: 2 });

    const dialog = screen.getByRole("alertdialog", { name: "Delete your account?" });
    expect(dialog).toHaveTextContent("1 card, with all their completions, notes and photos");
    expect(dialog).toHaveTextContent("2 friendships — you'll vanish from your friends' lists");
    expect(dialog).toHaveTextContent("Your profile: name, picture and friend code");
    expect(dialog).toHaveTextContent("This can't be undone.");
  });

  it("pluralizes zero and many", () => {
    renderDialog({ cardCount: 3, friendCount: 0 });

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("3 cards, with all their completions");
    expect(dialog).toHaveTextContent("0 friendships — you'll vanish");
  });

  it("describes what goes without numbers when the counts are unknown", () => {
    renderDialog({ cardCount: null, friendCount: null });

    const dialog = screen.getByRole("alertdialog", { name: "Delete your account?" });
    expect(dialog).toHaveTextContent(
      "All your cards, with all their completions, notes and photos",
    );
    expect(dialog).toHaveTextContent(
      "All your friendships — you'll vanish from your friends' lists",
    );
    expect(dialog).not.toHaveTextContent(/null|NaN|undefined/);
  });

  it("keeps the delete button disabled until DELETE is typed", () => {
    renderDialog();
    const deleteButton = screen.getByRole("button", { name: "Delete my account" });
    expect(deleteButton).toBeDisabled();

    typeConfirmation("delete");
    expect(deleteButton).toBeDisabled();

    typeConfirmation("DELET");
    expect(deleteButton).toBeDisabled();

    typeConfirmation(" DELETE ");
    expect(deleteButton).toBeEnabled();
  });

  it("stays pending while the deletion runs", async () => {
    let reject: (error: unknown) => void = () => {};
    const deleteAccount = vi.fn(() => new Promise<DeleteAccountResult>((_, r) => (reject = r)));
    const onBoundaryError = vi.fn();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    renderDialog({ deleteAccount, onBoundaryError });

    typeConfirmation("DELETE");
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));

    expect(deleteAccount).toHaveBeenCalledWith("DELETE");
    expect(await screen.findByRole("button", { name: /Deleting/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    await act(async () => reject(redirectError("/?deleted=1")));
    consoleError.mockRestore();
  });

  it("hands the action's redirect to Next instead of showing an error", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = redirectError("/?deleted=1");
    const deleteAccount = vi.fn().mockRejectedValue(error);
    const onBoundaryError = vi.fn();
    renderDialog({ deleteAccount, onBoundaryError });

    typeConfirmation("DELETE");
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));

    await waitFor(() => expect(onBoundaryError).toHaveBeenCalledWith(error));
    expect(unstable_rethrow).toHaveBeenCalledWith(error);
    expect(screen.queryByText("Something went wrong. Try again.")).not.toBeInTheDocument();
    // The landing page signs the client SDK out; the dialog doesn't navigate itself.
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("shows an error and lets the user try again", async () => {
    const deleteAccount = vi
      .fn()
      .mockResolvedValue({ ok: false, needsReauth: false, error: "That didn't work." });
    const { onClose } = renderDialog({ deleteAccount });

    typeConfirmation("DELETE");
    const deleteButton = screen.getByRole("button", { name: "Delete my account" });
    deleteButton.focus();
    fireEvent.click(deleteButton);

    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't work.");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeEnabled();
    // The submit button was disabled while pending; focus goes back to the input.
    // An effect moves it, which can run just after the alert renders, so wait.
    await waitFor(() => expect(screen.getByLabelText(/to confirm/i)).toHaveFocus());
    expect(onClose).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows a generic error and refocuses the input when the action throws", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const deleteAccount = vi.fn().mockRejectedValue(new Error("network down"));
    renderDialog({ deleteAccount });

    typeConfirmation("DELETE");
    const deleteButton = screen.getByRole("button", { name: "Delete my account" });
    deleteButton.focus();
    fireEvent.click(deleteButton);

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
    await waitFor(() => expect(screen.getByLabelText(/to confirm/i)).toHaveFocus());
    expect(unstable_rethrow).toHaveBeenCalledWith(new Error("network down"));
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("switches to the sign-in-again state when the action asks for it", async () => {
    const deleteAccount = vi
      .fn()
      .mockResolvedValue({ ok: false, needsReauth: true, error: "Sign in again." });
    renderDialog({ deleteAccount });

    typeConfirmation("DELETE");
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));

    expect(
      await screen.findByRole("alertdialog", { name: "Sign in again first" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeInTheDocument();
  });

  it("opens in the confirm state for a fresh sign-in when the device clock runs fast", () => {
    // The device clock is 10 minutes ahead of the server; the server signed the
    // user in "just now" by its own clock.
    const serverNow = Date.now() - 10 * MINUTE_MS;
    renderDialog({ signedInAt: Math.floor(serverNow / 1000), clockOffsetMs: 10 * MINUTE_MS });

    expect(screen.getByRole("alertdialog", { name: "Delete your account?" })).toBeInTheDocument();
  });

  it("still opens in the sign-in-again state for a stale sign-in once the clock offset is applied", () => {
    const serverNow = Date.now() - 10 * MINUTE_MS;
    renderDialog({
      signedInAt: Math.floor(serverNow / 1000) - 6 * 60,
      clockOffsetMs: 10 * MINUTE_MS,
    });

    expect(screen.getByRole("alertdialog", { name: "Sign in again first" })).toBeInTheDocument();
  });

  it("opens in the sign-in-again state for a stale sign-in and sends the user to sign in", async () => {
    renderDialog({ signedInAt: nowSeconds() - 10 * 60 });

    expect(screen.getByRole("alertdialog", { name: "Sign in again first" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/to confirm/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in?next=%2Fdashboard%2Fprofile"));
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/auth/session", { method: "DELETE" });
  });

  describe("closing", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("calls onClose after the exit animation when Cancel is clicked", () => {
      const { onClose } = renderDialog();

      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      });

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("alertdialog")).toHaveAttribute("data-state", "closing");

      act(() => {
        vi.advanceTimersByTime(150);
      });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("ignores Escape while the deletion is pending", async () => {
      let resolve: (result: DeleteAccountResult) => void = () => {};
      const deleteAccount = vi.fn(() => new Promise<DeleteAccountResult>((r) => (resolve = r)));
      const { onClose } = renderDialog({ deleteAccount });

      typeConfirmation("DELETE");
      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
      });
      act(() => {
        fireEvent.keyDown(document, { key: "Escape" });
        vi.advanceTimersByTime(150);
      });

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("alertdialog")).toHaveAttribute("data-state", "open");

      await act(async () => {
        resolve({ ok: false, needsReauth: false, error: "Nope." });
      });
    });
  });
});
