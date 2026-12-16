// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLinkStatus } from "next/link";
import { BackLink, BottomBackLink } from "./back-link";

vi.mock("next/link", async () => {
  const actual = await vi.importActual<typeof import("next/link")>("next/link");
  return { ...actual, useLinkStatus: vi.fn() };
});

describe("BackLink", () => {
  it("renders an icon link named by its label", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
    render(<BackLink href="/dashboard" label="Back to your cards" />);

    expect(screen.getByRole("link", { name: "Back to your cards" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });
});

describe("BottomBackLink", () => {
  it("renders a visible text link to the href inside a bottom navigation landmark", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
    render(<BottomBackLink href="/dashboard/friends" label="Back to friends" />);

    const nav = screen.getByRole("navigation", { name: "Page navigation, bottom" });
    const link = screen.getByRole("link", { name: "Back to friends" });
    expect(nav).toContainElement(link);
    expect(link).toHaveAttribute("href", "/dashboard/friends");
    expect(link).toHaveTextContent("Back to friends");
    expect(link).toHaveClass("min-h-11");
  });

  it("shows a spinner while the navigation is pending", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: true });
    render(<BottomBackLink href="/dashboard" label="Back to your cards" />);

    expect(screen.getByTestId("link-pending-spinner")).toBeInTheDocument();
  });
});
