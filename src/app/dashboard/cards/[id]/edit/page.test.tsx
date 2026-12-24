// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Card, Square } from "@/lib/firestore/cards";

vi.mock("@/lib/cards/access", () => ({ getOwnedCardOrNotFound: vi.fn() }));
vi.mock("./actions", () => ({ archiveCard: vi.fn(), deleteCard: vi.fn(), updateCard: vi.fn() }));
vi.mock("./archive-card-button", () => ({ ArchiveCardButton: () => null }));
vi.mock("./delete-card-button", () => ({ DeleteCardButton: () => null }));
vi.mock("../../_builder/card-builder", () => ({ CardBuilder: vi.fn(() => null) }));

import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { CardBuilder } from "../../_builder/card-builder";
import EditCardPage from "./page";

const square = (position: number, extra: Partial<Square> = {}): Square => ({
  id: `sq-${position}`,
  position,
  label: `Goal ${position}`,
  kind: "CHECK",
  goal: 1,
  isFreeSpace: false,
  ...extra,
});

async function builderProps(squares: Square[]) {
  vi.mocked(getOwnedCardOrNotFound).mockResolvedValue({
    id: "card-1",
    name: "2026 goals",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
    visibleToFriends: true,
    archivedAt: null,
    squares,
  } as Card);
  render(await EditCardPage({ params: Promise.resolve({ id: "card-1" }) }));
  return vi.mocked(CardBuilder).mock.calls[0][0];
}

describe("EditCardPage", () => {
  beforeEach(() => {
    vi.mocked(CardBuilder).mockClear();
  });

  it("hands the builder which squares are hidden, center included", async () => {
    const props = await builderProps([
      square(0, { hiddenFromFriends: true }),
      square(1),
      square(4, { isCustomFreeSpace: true, hiddenFromFriends: true }),
    ]);

    expect(props.initialSquares).toStrictEqual([
      { id: "sq-0", label: "Goal 0", kind: "CHECK", goal: 1, position: 0, hiddenFromFriends: true },
      { id: "sq-1", label: "Goal 1", kind: "CHECK", goal: 1, position: 1 },
    ]);
    expect(props.initialSettings).toHaveProperty("customFreeSpaceHiddenFromFriends", true);
  });

  it("leaves the center's flag out when it's visible", async () => {
    const props = await builderProps([square(4, { isCustomFreeSpace: true })]);

    expect(props.initialSettings).not.toHaveProperty("customFreeSpaceHiddenFromFriends");
  });
});
