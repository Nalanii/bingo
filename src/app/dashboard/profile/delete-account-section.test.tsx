// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteAccountSection } from "./delete-account-section";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  unstable_rethrow: vi.fn(),
}));
vi.mock("firebase/auth", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ auth: {} }));
// The real action pulls in server-only modules.
vi.mock("./account-actions", () => ({ deleteAccountAction: vi.fn() }));

const MINUTE_MS = 60 * 1000;
const DEVICE_NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
}

describe("DeleteAccountSection", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(DEVICE_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens the confirm step for a fresh sign-in when the device clock is 10 minutes fast", () => {
    // The server rendered the page "now" by its clock, right after the sign-in.
    const serverNow = DEVICE_NOW - 10 * MINUTE_MS;
    render(
      <DeleteAccountSection
        cardCount={1}
        friendCount={0}
        signedInAt={Math.floor(serverNow / 1000)}
        serverNow={serverNow}
      />,
    );

    openDialog();

    expect(screen.getByRole("alertdialog", { name: "Delete your account?" })).toBeInTheDocument();
  });

  it("measures the clock offset at mount, not when the dialog opens", () => {
    // Same clocks, fresh sign-in at render; the user opens the dialog 6 minutes later.
    render(
      <DeleteAccountSection
        cardCount={1}
        friendCount={0}
        signedInAt={Math.floor(DEVICE_NOW / 1000)}
        serverNow={DEVICE_NOW}
      />,
    );
    vi.setSystemTime(DEVICE_NOW + 6 * MINUTE_MS);

    openDialog();

    expect(screen.getByRole("alertdialog", { name: "Sign in again first" })).toBeInTheDocument();
  });

  it("passes unknown counts through to the dialog", () => {
    render(
      <DeleteAccountSection
        cardCount={null}
        friendCount={null}
        signedInAt={Math.floor(DEVICE_NOW / 1000)}
        serverNow={DEVICE_NOW}
      />,
    );

    openDialog();

    expect(screen.getByRole("alertdialog")).toHaveTextContent("All your cards");
  });
});
