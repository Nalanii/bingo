// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendSignInLinkToEmail = vi.fn();

vi.mock("firebase/auth", () => ({
  sendSignInLinkToEmail: (...args: unknown[]) => sendSignInLinkToEmail(...args),
}));
vi.mock("@/lib/firebase/client", () => ({ auth: { name: "mock-auth" } }));

import { EMAIL_FOR_SIGN_IN_KEY } from "@/lib/email-link";
import { EmailLinkSignInForm } from "./email-link-sign-in-form";

function submit(value: string) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
}

describe("EmailLinkSignInForm", () => {
  beforeEach(() => {
    sendSignInLinkToEmail.mockReset();
    // Node's experimental localStorage shadows jsdom's; use an in-memory stand-in.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    });
    window.history.replaceState(null, "", "/sign-in");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows an inline error and skips Firebase for an invalid email", () => {
    render(<EmailLinkSignInForm />);
    submit("not-an-email");

    const input = screen.getByLabelText("Email");
    expect(screen.getByText("That doesn't look like an email address.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "email-link-error");
    expect(sendSignInLinkToEmail).not.toHaveBeenCalled();
  });

  it("sends the link, stores the normalized email, and shows the success message", async () => {
    sendSignInLinkToEmail.mockResolvedValue(undefined);
    window.history.replaceState(null, "", "/sign-in?next=%2Fdashboard%2Ffriends");
    render(<EmailLinkSignInForm />);
    submit("  Player@Example.COM ");

    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Check your inbox!"));
    expect(status.querySelector("strong")).toHaveTextContent("player@example.com");
    expect(status).toHaveTextContent("We'll only create your account once you confirm.");

    expect(sendSignInLinkToEmail).toHaveBeenCalledWith(
      { name: "mock-auth" },
      "player@example.com",
      {
        url: `${window.location.origin}/sign-in/finish?next=${encodeURIComponent("/dashboard/friends")}`,
        handleCodeInApp: true,
      },
    );
    expect(window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY)).toBe("player@example.com");
  });

  it("returns to the form from 'Use a different email'", async () => {
    sendSignInLinkToEmail.mockResolvedValue(undefined);
    render(<EmailLinkSignInForm />);
    submit("player@example.com");

    fireEvent.click(await screen.findByRole("button", { name: "Use a different email" }));

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByLabelText("Email")).toHaveFocus();
  });

  it("shows an alert and logs when sending fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    sendSignInLinkToEmail.mockRejectedValue(new Error("network"));
    render(<EmailLinkSignInForm />);
    submit("player@example.com");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn't send that link. Please try again in a moment.");
    expect(consoleError).toHaveBeenCalled();
    expect(window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY)).toBeNull();
  });

  it("maps auth/invalid-email to the inline invalid-email message", async () => {
    sendSignInLinkToEmail.mockRejectedValue({ code: "auth/invalid-email" });
    render(<EmailLinkSignInForm />);
    submit("player@example.com");

    await waitFor(() =>
      expect(screen.getByText("That doesn't look like an email address.")).toBeInTheDocument(),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("That doesn't look like an email address.");
    expect(screen.getByLabelText("Email")).toHaveFocus();
  });

  it("focuses the input on an invalid submit and clears the error when editing", () => {
    render(<EmailLinkSignInForm />);
    submit("nope");

    const input = screen.getByLabelText("Email");
    expect(screen.getByRole("alert")).toHaveTextContent("That doesn't look like an email address.");
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: "nope@" } });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).not.toHaveAttribute("aria-describedby");
  });

  it("still shows success when localStorage is unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("denied");
      },
    });
    sendSignInLinkToEmail.mockResolvedValue(undefined);
    render(<EmailLinkSignInForm />);
    submit("player@example.com");

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Check your inbox!"));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("shows 'Sending…' while the send is pending", async () => {
    let resolveSend: () => void = () => {};
    sendSignInLinkToEmail.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveSend = resolve;
      }),
    );
    render(<EmailLinkSignInForm />);
    submit("player@example.com");

    const button = await screen.findByRole("button", { name: "Sending…" });
    expect(button).toBeDisabled();

    resolveSend();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Check your inbox!"));
  });
});
