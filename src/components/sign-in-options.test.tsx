// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/google-sign-in-button", () => ({
  GoogleSignInButton: ({
    onConfirmingChange,
  }: {
    onConfirmingChange?: (confirming: boolean) => void;
  }) => (
    <>
      <button onClick={() => onConfirmingChange?.(true)}>Show prompt</button>
      <button onClick={() => onConfirmingChange?.(false)}>Hide prompt</button>
    </>
  ),
}));
vi.mock("@/components/email-link-sign-in-form", () => ({
  EmailLinkSignInForm: () => <form aria-label="Email sign-in" />,
}));

import { SignInOptions } from "./sign-in-options";

describe("SignInOptions", () => {
  afterEach(() => {
    cleanup();
  });

  it("hides the email option while Google's new-account prompt is showing", () => {
    render(<SignInOptions />);
    expect(screen.getByRole("form", { name: "Email sign-in" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Show prompt" }));
    expect(screen.queryByRole("form", { name: "Email sign-in" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Hide prompt" }));
    expect(screen.getByRole("form", { name: "Email sign-in" })).toBeVisible();
  });
});
