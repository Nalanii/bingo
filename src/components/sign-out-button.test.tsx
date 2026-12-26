// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { SignOutButton } from "./sign-out-button";
import { UnsavedChangesProvider } from "./unsaved-changes-provider";

const { push, refresh, signOut } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
vi.mock("firebase/auth", () => ({ signOut }));
vi.mock("@/lib/firebase/client", () => ({ auth: {} }));

function Form() {
  useUnsavedChanges(true);
  return null;
}

function renderButton(dirty: boolean) {
  render(
    <UnsavedChangesProvider>
      {dirty && <Form />}
      <SignOutButton />
    </UnsavedChangesProvider>,
  );
  return screen.getByRole("button", { name: "Sign out" });
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

beforeEach(() => {
  vi.clearAllMocks();
  signOut.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
});

describe("SignOutButton", () => {
  it("signs out at once when nothing is unsaved", async () => {
    fireEvent.click(renderButton(false));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/auth/session", { method: "DELETE" });
  });

  it("does not sign out on Keep editing, and takes focus back", async () => {
    const button = renderButton(true);

    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    await dialogGone();

    expect(signOut).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("signs out only after Discard", async () => {
    fireEvent.click(renderButton(true));
    expect(signOut).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
