// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DraftCard } from "@/lib/firestore/cards";

vi.mock("@/lib/cards/access", () => ({ getOwnedDraftOrNotFound: vi.fn() }));
vi.mock("../../drafts/actions", () => ({ publishDraft: vi.fn(), saveDraft: vi.fn() }));
vi.mock("../../_builder/card-builder", () => ({ CardBuilder: vi.fn(() => null) }));

import { getOwnedDraftOrNotFound } from "@/lib/cards/access";
import { CardBuilder } from "../../_builder/card-builder";
import DraftCardPage from "./page";

async function builderProps(customFreeSpaceHiddenFromFriends: boolean) {
  vi.mocked(getOwnedDraftOrNotFound).mockResolvedValue({
    id: "draft-1",
    name: "2026 goals",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
    visibleToFriends: true,
    customFreeSpaceLabel: "Run a marathon",
    customFreeSpaceHiddenFromFriends,
    squares: [{ label: "Read", kind: "CHECK", goal: 1, hiddenFromFriends: true }],
  } as DraftCard);
  render(await DraftCardPage({ params: Promise.resolve({ id: "draft-1" }) }));
  return vi.mocked(CardBuilder).mock.calls[0][0];
}

describe("DraftCardPage", () => {
  beforeEach(() => {
    vi.mocked(CardBuilder).mockClear();
  });

  it("hands the builder which squares are hidden, center included", async () => {
    const props = await builderProps(true);

    expect(props.draft?.squares[0]).toHaveProperty("hiddenFromFriends", true);
    expect(props.initialSettings).toHaveProperty("customFreeSpaceHiddenFromFriends", true);
  });

  it("leaves the center's flag out when it's visible", async () => {
    const props = await builderProps(false);

    expect(props.initialSettings).not.toHaveProperty("customFreeSpaceHiddenFromFriends");
  });
});
