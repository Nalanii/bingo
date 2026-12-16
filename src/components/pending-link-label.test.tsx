// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLinkStatus } from "next/link";
import { PendingLinkLabel } from "./pending-link-label";

vi.mock("next/link", () => ({
  useLinkStatus: vi.fn(),
}));

describe("PendingLinkLabel", () => {
  it("shows the label and no spinner when the navigation is idle", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
    render(<PendingLinkLabel>Cards</PendingLinkLabel>);

    expect(screen.getByText("Cards")).not.toHaveClass("invisible");
    expect(screen.queryByTestId("link-pending-spinner")).not.toBeInTheDocument();
  });

  it("keeps the label in place but hidden, and shows a spinner, while pending", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: true });
    render(<PendingLinkLabel>Cards</PendingLinkLabel>);

    expect(screen.getByText("Cards")).toHaveClass("invisible");
    expect(screen.getByTestId("link-pending-spinner")).toHaveAttribute("aria-hidden", "true");
  });

  it("sizes the spinner to match an icon label when asked", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: true });
    render(<PendingLinkLabel spinnerClassName="h-5 w-5">icon</PendingLinkLabel>);

    const spinner = screen.getByTestId("link-pending-spinner");
    expect(spinner).toHaveClass("h-5", "w-5");
    expect(spinner).not.toHaveClass("h-4");
  });
});
