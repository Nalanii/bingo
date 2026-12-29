// @vitest-environment jsdom
import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Card, Square } from "@/lib/firestore/cards";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));
// The real modules initialize the Firebase Admin SDK on import, so stub them.
vi.mock("@/lib/cards/access", () => ({ getOwnedCardOrNotFound: vi.fn() }));
vi.mock("@/lib/firestore/completions", () => ({ getCompletions: vi.fn(async () => []) }));
vi.mock("@/components/bingo-grid", () => ({ BingoGrid: () => null }));
vi.mock("../edit/actions", () => ({ deleteCard: vi.fn() }));
vi.mock("../edit/delete-card-button", () => ({ DeleteCardButton: () => null }));
vi.mock("./actions", () => ({ unarchiveCard: vi.fn() }));
vi.mock("./unarchive-card-button", () => ({ UnarchiveCardButton: () => null }));
vi.mock("./share-card-button", () => ({ ShareCardButton: vi.fn(() => null) }));

import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { ShareCardButton } from "./share-card-button";
import CardGridPage from "./page";

const square = (position: number, extra: Partial<Square> = {}): Square => ({
  id: `sq-${position}`,
  position,
  label: `Goal ${position}`,
  kind: "CHECK",
  goal: 1,
  isFreeSpace: false,
  ...extra,
});

async function renderPage(squares: Square[], archivedAt: Date | null = null) {
  vi.mocked(getOwnedCardOrNotFound).mockResolvedValue({
    id: "card-1",
    ownerId: "u1",
    name: "2026 goals",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
    visibleToFriends: true,
    archivedAt,
    squares,
  } as Card);
  render(
    await CardGridPage({
      params: Promise.resolve({ id: "card-1" }),
      searchParams: Promise.resolve({}),
    }),
  );
}

const shareProps = () => vi.mocked(ShareCardButton).mock.calls[0]?.[0];

describe("CardGridPage sharing", () => {
  beforeEach(() => {
    vi.mocked(ShareCardButton).mockClear();
  });

  it("gives the share button the card and how many squares are hidden", async () => {
    await renderPage([
      square(0, { hiddenFromFriends: true }),
      square(1),
      square(4, { isCustomFreeSpace: true, hiddenFromFriends: true }),
    ]);

    expect(shareProps()).toEqual({
      cardId: "card-1",
      cardName: "2026 goals",
      hiddenSquareCount: 2,
    });
  });

  it("counts none when nothing is hidden", async () => {
    await renderPage([square(0), square(1)]);

    expect(shareProps()).toHaveProperty("hiddenSquareCount", 0);
  });

  it("offers no share button on an archived card", async () => {
    await renderPage([square(0)], new Date("2026-12-01"));

    expect(ShareCardButton).not.toHaveBeenCalled();
  });
});
