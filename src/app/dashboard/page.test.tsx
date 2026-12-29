// @vitest-environment jsdom
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ redirect: vi.fn(), unstable_rethrow: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));
// The real modules initialize the Firebase Admin SDK on import, so stub them.
vi.mock("@/lib/auth", () => ({ getUser: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ listCardsAndDraftsByOwner: vi.fn() }));
vi.mock("@/lib/firestore/card-sharing", () => ({ listCardInvites: vi.fn() }));
vi.mock("@/lib/firestore/completions", () => ({ getCompletionCountsBySquare: vi.fn() }));
vi.mock("./cards/drafts/actions", () => ({ deleteDraft: vi.fn() }));
vi.mock("./invite-actions", () => ({ acceptCardInvite: vi.fn(), declineCardInvite: vi.fn() }));

import { getUser } from "@/lib/auth";
import { listCardInvites } from "@/lib/firestore/card-sharing";
import { listCardsAndDraftsByOwner } from "@/lib/firestore/cards";
import DashboardPage from "./page";

const GONE = "That card isn't available any more.";

async function renderPage(searchParams: { inviteGone?: string } = {}) {
  render(await DashboardPage({ searchParams: Promise.resolve(searchParams) }));
}

describe("DashboardPage invitations", () => {
  beforeEach(() => {
    vi.mocked(getUser).mockResolvedValue({ uid: "u1", email: "a@example.com", authTime: 0 });
    vi.mocked(listCardsAndDraftsByOwner).mockResolvedValue({ cards: [], drafts: [] });
    vi.mocked(listCardInvites).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("renders the user's pending invitations", async () => {
    vi.mocked(listCardInvites).mockResolvedValue([
      {
        cardId: "card-1",
        cardName: "Summer",
        gridSize: 3,
        sender: { uid: "u2", displayName: "Ada", avatarUrl: null },
      },
    ]);

    await renderPage();

    expect(listCardInvites).toHaveBeenCalledWith("u1");
    expect(screen.getByRole("region", { name: "Invitations" })).toHaveTextContent("Summer");
    expect(screen.getByRole("button", { name: "Add to my cards: Summer" })).toBeInTheDocument();
  });

  it("still shows the dashboard when invitations can't be loaded", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("invites failed");
    vi.mocked(listCardInvites).mockRejectedValue(failure);

    await renderPage();

    expect(screen.getByRole("heading", { name: "My Cards" })).toBeInTheDocument();
    expect(screen.getByText("No cards yet")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Invitations" })).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), failure);
    consoleError.mockRestore();
  });

  it("says so when the accepted card was no longer available", async () => {
    await renderPage({ inviteGone: "1" });

    expect(screen.getByRole("status")).toHaveTextContent(GONE);
  });

  it("shows no such notice otherwise", async () => {
    await renderPage();

    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
  });
});
