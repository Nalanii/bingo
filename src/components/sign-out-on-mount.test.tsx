// @vitest-environment jsdom
import { StrictMode } from "react";
import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signOut } from "firebase/auth";
import { SignOutOnMount } from "./sign-out-on-mount";

const auth = vi.hoisted(() => ({ name: "client-auth" }));
vi.mock("firebase/auth", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ auth }));

const mockSignOut = vi.mocked(signOut);

describe("SignOutOnMount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignOut.mockResolvedValue(undefined);
  });

  it("signs the client SDK out once on mount and renders nothing", () => {
    const { container, rerender } = render(<SignOutOnMount />);
    rerender(<SignOutOnMount />);

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockSignOut).toHaveBeenCalledWith(auth);
    expect(container).toBeEmptyDOMElement();
  });

  it("signs out only once under Strict Mode's double effects", () => {
    render(
      <StrictMode>
        <SignOutOnMount />
      </StrictMode>,
    );

    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it("logs rather than throws when signing out fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("offline");
    mockSignOut.mockRejectedValue(failure);

    render(<SignOutOnMount />);

    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure));
    consoleError.mockRestore();
  });
});
