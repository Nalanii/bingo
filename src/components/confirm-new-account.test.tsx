// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.fn();
const establishServerSession = vi.fn();

vi.mock("firebase/auth", () => ({ signOut: (...args: unknown[]) => signOut(...args) }));
vi.mock("@/lib/firebase/client", () => ({ auth: { name: "mock-auth" } }));
vi.mock("@/lib/firebase/session-client", () => ({
  establishServerSession: (...args: unknown[]) => establishServerSession(...args),
}));

import { ConfirmNewAccount } from "./confirm-new-account";

const deleteUser = vi.fn();
const USER = { uid: "u1", email: "fallback@example.com", delete: deleteUser } as unknown as User;

function renderPrompt(email: string | null = "player@example.com") {
  const onCreated = vi.fn();
  const onCancelled = vi.fn();
  render(
    <ConfirmNewAccount user={USER} email={email} onCreated={onCreated} onCancelled={onCancelled} />,
  );
  return { onCreated, onCancelled };
}

describe("ConfirmNewAccount", () => {
  beforeEach(() => {
    for (const fn of [signOut, establishServerSession, deleteUser]) fn.mockReset();
    signOut.mockResolvedValue(undefined);
    deleteUser.mockResolvedValue(undefined);
    establishServerSession.mockResolvedValue({ status: "signedIn" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("names the email, is announced as an alert dialog, and takes focus", () => {
    renderPrompt();

    const prompt = screen.getByRole("alertdialog", { name: "New here?" });
    expect(prompt).toHaveAccessibleDescription(
      /There's no Bingoal account for player@example\.com yet\. Want us to create a new one\?/,
    );
    expect(prompt).toHaveFocus();
    expect(screen.getByRole("button", { name: "Create my account" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel, use a different account" })).toBeEnabled();
  });

  it("falls back to the Firebase user's email when the server gave none", () => {
    renderPrompt(null);

    expect(screen.getByRole("alertdialog")).toHaveAccessibleDescription(
      /no Bingoal account for fallback@example\.com yet/,
    );
  });

  it("creates the account and hands over to onCreated", async () => {
    const { onCreated, onCancelled } = renderPrompt();

    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(establishServerSession).toHaveBeenCalledWith(USER, { createAccount: true });
    expect(onCancelled).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
    // Stays busy while the caller navigates, so it can't be pressed twice.
    expect(screen.getByRole("button", { name: "Creating your account…" })).toBeDisabled();
  });

  it("shows an alert and lets the user retry when creating fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    establishServerSession.mockRejectedValueOnce(new Error("network"));
    const { onCreated } = renderPrompt();

    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't create your account. Please try again.",
    );
    expect(consoleError).toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("treats a second needsAccount answer as a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    establishServerSession.mockResolvedValue({ status: "needsAccount", email: null });
    const { onCreated } = renderPrompt();

    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("on cancel deletes the Auth user, signs out, then hands over to onCancelled", async () => {
    const { onCreated, onCancelled } = renderPrompt();

    fireEvent.click(screen.getByRole("button", { name: "Cancel, use a different account" }));

    await waitFor(() => expect(onCancelled).toHaveBeenCalledTimes(1));
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ name: "mock-auth" });
    expect(signOut.mock.invocationCallOrder[0]).toBeLessThan(
      onCancelled.mock.invocationCallOrder[0],
    );
    expect(establishServerSession).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("still signs out and returns when deleting the Auth user fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    deleteUser.mockRejectedValue({ code: "auth/requires-recent-login" });
    signOut.mockRejectedValue(new Error("offline"));
    const { onCancelled } = renderPrompt();

    fireEvent.click(screen.getByRole("button", { name: "Cancel, use a different account" }));

    await waitFor(() => expect(onCancelled).toHaveBeenCalledTimes(1));
    expect(signOut).toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
