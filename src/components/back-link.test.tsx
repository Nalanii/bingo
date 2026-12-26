// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLinkStatus } from "next/link";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { BackLink, BottomBackLink } from "./back-link";
import { UnsavedChangesProvider } from "./unsaved-changes-provider";

vi.mock("next/navigation", async () => {
  const actual = await vi.importActual<typeof import("next/navigation")>("next/navigation");
  return { ...actual, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) };
});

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

  it("has no divider by default", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
    render(<BottomBackLink href="/dashboard" label="Back to your cards" />);

    expect(screen.getByRole("navigation")).not.toHaveClass("border-t-2");
  });

  it("can be separated from the content above by a divider", () => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
    render(<BottomBackLink href="/dashboard" label="Back to your cards" separated />);

    expect(screen.getByRole("navigation")).toHaveClass("border-t-2", "border-border", "mt-6");
  });
});

function DirtyForm() {
  useUnsavedChanges(true);
  return null;
}

describe("with unsaved changes", () => {
  // The real `Link` only handles clicks when a router is mounted. Outside a
  // Next.js build `next/link` is the Pages Router one, with the same
  // `onNavigate` contract, so that is the router context to provide.
  const router = {
    push: vi.fn(() => Promise.resolve(true)),
    replace: vi.fn(() => Promise.resolve(true)),
    prefetch: vi.fn(() => Promise.resolve()),
    asPath: "/",
    isLocaleDomain: false,
  };

  it.each([
    ["BackLink", BackLink],
    ["BottomBackLink", BottomBackLink],
  ])("%s asks before navigating", (_name, Component) => {
    vi.mocked(useLinkStatus).mockReturnValue({ pending: false });
    render(
      <RouterContext.Provider value={router as never}>
        <UnsavedChangesProvider>
          <DirtyForm />
          <Component href="/dashboard" label="Back to your cards" />
        </UnsavedChangesProvider>
      </RouterContext.Provider>,
    );

    fireEvent.click(screen.getByRole("link", { name: "Back to your cards" }));

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });
});
