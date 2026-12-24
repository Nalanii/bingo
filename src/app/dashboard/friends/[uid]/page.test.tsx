// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getUser: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ listCardsByOwner: vi.fn() }));
vi.mock("@/lib/firestore/completions", () => ({ getCompletionCountsBySquare: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn(), getPublicProfile: vi.fn() }));

import { getUser } from "@/lib/auth";
import { listCardsByOwner, type CardSummary } from "@/lib/firestore/cards";
import { getCompletionCountsBySquare } from "@/lib/firestore/completions";
import { areFriends, getPublicProfile } from "@/lib/firestore/friends";
import FriendCardsPage from "./page";

const HIDDEN_LABEL = "Secret surprise party";

const card: CardSummary = {
  id: "card-1",
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: false,
  layout: "SET",
  squares: [
    {
      id: "sq-1",
      position: 0,
      label: HIDDEN_LABEL,
      kind: "CHECK",
      goal: 1,
      isFreeSpace: false,
      hiddenFromFriends: true,
    },
  ],
  visibleToFriends: true,
  archivedAt: null,
};

describe("FriendCardsPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUser).mockResolvedValue({ uid: "viewer" } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(areFriends).mockResolvedValue(true);
    vi.mocked(getPublicProfile).mockResolvedValue({
      displayName: "Sam",
      avatarUrl: null,
    } as Awaited<ReturnType<typeof getPublicProfile>>);
    vi.mocked(getCompletionCountsBySquare).mockResolvedValue({});
  });

  it.each([
    ["ranked", null],
    ["archived", new Date("2026-12-01T00:00:00.000Z")],
  ])("never renders a hidden label on a %s card", async (_name, archivedAt) => {
    vi.mocked(listCardsByOwner).mockResolvedValue([{ ...card, archivedAt }]);

    const tree = JSON.stringify(
      await FriendCardsPage({ params: Promise.resolve({ uid: "owner" }) }),
    );

    expect(tree).toContain('"isRedacted":true');
    expect(tree).not.toContain(HIDDEN_LABEL);
  });
});
