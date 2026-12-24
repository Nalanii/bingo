// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));
vi.mock("@/lib/auth", () => ({ getUser: vi.fn(), getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firestore/cards", () => ({ getCard: vi.fn(), getDraft: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn() }));

import { getUser, getUserCheckingRevocation } from "@/lib/auth";
import { getCard, getDraft, type Card, type DraftCard } from "@/lib/firestore/cards";
import { areFriends } from "@/lib/firestore/friends";
import {
  ARCHIVED_CARD_ERROR,
  canViewCard,
  getFriendCard,
  getFriendCardOrNotFound,
  getOwnedCard,
  getOwnedCardOrNotFound,
  getOwnedDraft,
  getOwnedDraftOrNotFound,
  getOwnedWritableCard,
  redactCardForFriend,
} from "./access";

const OWNER = "owner-1";
const VIEWER = "viewer-1";

const card: Card = {
  id: "card-1",
  ownerId: OWNER,
  status: "ACTIVE",
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: false,
  layout: "SET",
  squares: [],
  visibleToFriends: true,
  archivedAt: null,
};

const draftCard: Card = { ...card, status: "DRAFT" };
const archivedCard: Card = { ...card, archivedAt: new Date("2026-12-01T00:00:00.000Z") };

describe("canViewCard", () => {
  const base = { ownerId: OWNER, status: "ACTIVE" } as const;

  it("always lets the owner see their own card, even when hidden", () => {
    expect(canViewCard({ ...base, visibleToFriends: false }, OWNER, false)).toBe(true);
  });

  it("lets a friend see a card that's visible to friends", () => {
    expect(canViewCard({ ...base, visibleToFriends: true }, VIEWER, true)).toBe(true);
  });

  it("hides a card from friends when the owner turned visibility off", () => {
    expect(canViewCard({ ...base, visibleToFriends: false }, VIEWER, true)).toBe(false);
  });

  it("never shows a card to someone who isn't the owner's friend", () => {
    expect(canViewCard({ ...base, visibleToFriends: true }, VIEWER, false)).toBe(false);
  });

  it("never shows a draft to a friend, even when visible to friends", () => {
    expect(canViewCard({ ...base, status: "DRAFT", visibleToFriends: true }, VIEWER, true)).toBe(
      false,
    );
  });

  it("never shows a draft read-only to its owner", () => {
    expect(canViewCard({ ...base, status: "DRAFT", visibleToFriends: true }, OWNER, false)).toBe(
      false,
    );
  });
});

describe("getOwnedCardOrNotFound", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getCard).mockResolvedValue(card);
  });

  it("returns the owner's card", async () => {
    await expect(getOwnedCardOrNotFound(card.id)).resolves.toEqual(card);
  });

  it("returns the owner's archived card, which stays viewable", async () => {
    vi.mocked(getCard).mockResolvedValue(archivedCard);
    await expect(getOwnedCardOrNotFound(card.id)).resolves.toEqual(archivedCard);
  });

  it("redirects the owner's draft to the draft builder", async () => {
    vi.mocked(getCard).mockResolvedValue(draftCard);
    await expect(getOwnedCardOrNotFound(card.id)).rejects.toThrow(
      "NEXT_REDIRECT:/dashboard/cards/card-1/draft",
    );
  });

  it("404s another user's draft instead of redirecting", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...draftCard, ownerId: "someone-else" });
    await expect(getOwnedCardOrNotFound(card.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe.each([
  ["getOwnedCard", getOwnedCard],
  ["getOwnedWritableCard", getOwnedWritableCard],
])("%s", (_name, resolveOwnedCard) => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: OWNER } as Awaited<
      ReturnType<typeof getUserCheckingRevocation>
    >);
    vi.mocked(getCard).mockResolvedValue(card);
  });

  it("returns the owner's active card", async () => {
    await expect(resolveOwnedCard(card.id)).resolves.toEqual({ ok: true, card });
  });

  it("refuses a signed-out user", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);
    await expect(resolveOwnedCard(card.id)).resolves.toEqual({
      ok: false,
      error: "You need to sign in to do that.",
    });
  });

  it("refuses another user's card", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...card, ownerId: "someone-else" });
    await expect(resolveOwnedCard(card.id)).resolves.toEqual({
      ok: false,
      error: "Card not found.",
    });
  });

  it("refuses a missing card", async () => {
    vi.mocked(getCard).mockResolvedValue(null);
    await expect(resolveOwnedCard(card.id)).resolves.toEqual({
      ok: false,
      error: "Card not found.",
    });
  });

  it("refuses a draft", async () => {
    vi.mocked(getCard).mockResolvedValue(draftCard);
    await expect(resolveOwnedCard(card.id)).resolves.toEqual({
      ok: false,
      error: "This card is still a draft.",
    });
  });
});

describe("archived cards", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: OWNER } as Awaited<
      ReturnType<typeof getUserCheckingRevocation>
    >);
    vi.mocked(getCard).mockResolvedValue(archivedCard);
  });

  it("pass the read-only getOwnedCard check", async () => {
    await expect(getOwnedCard(card.id)).resolves.toEqual({ ok: true, card: archivedCard });
  });

  it("are refused by getOwnedWritableCard", async () => {
    await expect(getOwnedWritableCard(card.id)).resolves.toEqual({
      ok: false,
      error: ARCHIVED_CARD_ERROR,
    });
    expect(ARCHIVED_CARD_ERROR).toBe("This card is archived.");
  });

  it("still 404 for another user rather than leaking that they're archived", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...archivedCard, ownerId: "someone-else" });
    await expect(getOwnedWritableCard(card.id)).resolves.toEqual({
      ok: false,
      error: "Card not found.",
    });
  });
});

describe("getOwnedDraftOrNotFound", () => {
  const draft: DraftCard = {
    id: "card-1",
    ownerId: OWNER,
    name: "Ideas",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
    visibleToFriends: true,
    customFreeSpaceLabel: null,
    squares: [],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getDraft).mockResolvedValue(draft);
    vi.mocked(getCard).mockResolvedValue(null);
  });

  it("returns the owner's draft without reading the card", async () => {
    await expect(getOwnedDraftOrNotFound(draft.id)).resolves.toEqual(draft);
    expect(getCard).not.toHaveBeenCalled();
  });

  it("redirects signed-out visitors home", async () => {
    vi.mocked(getUser).mockResolvedValue(null);
    await expect(getOwnedDraftOrNotFound(draft.id)).rejects.toThrow("NEXT_REDIRECT:/");
  });

  it("redirects an owned active card to its play view", async () => {
    vi.mocked(getDraft).mockResolvedValue(null);
    vi.mocked(getCard).mockResolvedValue(card);
    await expect(getOwnedDraftOrNotFound(card.id)).rejects.toThrow(
      "NEXT_REDIRECT:/dashboard/cards/card-1/play",
    );
  });

  it("404s another user's active card", async () => {
    vi.mocked(getDraft).mockResolvedValue(null);
    vi.mocked(getCard).mockResolvedValue({ ...card, ownerId: "someone-else" });
    await expect(getOwnedDraftOrNotFound(card.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("404s another user's draft", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ...draft, ownerId: "someone-else" });
    await expect(getOwnedDraftOrNotFound(draft.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("404s a missing id", async () => {
    vi.mocked(getDraft).mockResolvedValue(null);
    await expect(getOwnedDraftOrNotFound("missing")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("getFriendCardOrNotFound", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUser).mockResolvedValue({ uid: VIEWER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getCard).mockResolvedValue(card);
    vi.mocked(areFriends).mockResolvedValue(true);
  });

  it("returns a friend's visible card", async () => {
    await expect(getFriendCardOrNotFound(OWNER, card.id)).resolves.toEqual(card);
    expect(areFriends).toHaveBeenCalledWith(VIEWER, OWNER);
  });

  it("redirects signed-out visitors home", async () => {
    vi.mocked(getUser).mockResolvedValue(null);
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow("NEXT_REDIRECT:/");
  });

  it("404s a card hidden from friends", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...card, visibleToFriends: false });
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("404s when the viewer isn't the owner's friend", async () => {
    vi.mocked(areFriends).mockResolvedValue(false);
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("404s when the card doesn't belong to the friend in the URL", async () => {
    await expect(getFriendCardOrNotFound("someone-else", card.id)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    // Friendship is read speculatively, but it never grants access to a card
    // owned by someone else.
    expect(areFriends).toHaveBeenCalledWith(VIEWER, "someone-else");
  });

  it("starts the friendship check before the card read resolves", async () => {
    vi.mocked(getCard).mockReturnValue(new Promise(() => {}));
    void getFriendCardOrNotFound(OWNER, card.id);
    await vi.waitFor(() => expect(areFriends).toHaveBeenCalledWith(VIEWER, OWNER));
  });

  it("doesn't look up friendship for the owner", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow("NEXT_REDIRECT");
    expect(areFriends).not.toHaveBeenCalled();
  });

  it("404s a friend's draft, even when visible to friends", async () => {
    vi.mocked(getCard).mockResolvedValue(draftCard);
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("404s a missing card", async () => {
    vi.mocked(getCard).mockResolvedValue(null);
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("sends the owner to their own play view", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    await expect(getFriendCardOrNotFound(OWNER, card.id)).rejects.toThrow(
      `NEXT_REDIRECT:/dashboard/cards/${card.id}/play`,
    );
  });
});

describe("getFriendCard", () => {
  const notFound = { ok: false, error: "Card not found." };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUser).mockResolvedValue({ uid: VIEWER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getCard).mockResolvedValue(card);
    vi.mocked(areFriends).mockResolvedValue(true);
  });

  it("returns a friend's visible card", async () => {
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual({ ok: true, card });
    expect(areFriends).toHaveBeenCalledWith(VIEWER, OWNER);
  });

  it("lets the owner read their own card without a friend lookup", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual({ ok: true, card });
    expect(areFriends).not.toHaveBeenCalled();
  });

  it("returns a generic error for a signed-out viewer", async () => {
    vi.mocked(getUser).mockResolvedValue(null);
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual(notFound);
  });

  it("returns a generic error when the viewer isn't the owner's friend", async () => {
    vi.mocked(areFriends).mockResolvedValue(false);
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual(notFound);
  });

  it("returns a generic error when the card isn't the given friend's", async () => {
    await expect(getFriendCard("someone-else", card.id)).resolves.toEqual(notFound);
  });

  it("starts the friendship check before the card read resolves", async () => {
    vi.mocked(getCard).mockReturnValue(new Promise(() => {}));
    void getFriendCard(OWNER, card.id);
    await vi.waitFor(() => expect(areFriends).toHaveBeenCalledWith(VIEWER, OWNER));
  });

  it("returns a generic error for a missing card", async () => {
    vi.mocked(getCard).mockResolvedValue(null);
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual(notFound);
  });

  it("returns a generic error for a friend's draft", async () => {
    vi.mocked(getCard).mockResolvedValue(draftCard);
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual(notFound);
  });

  it("returns a generic error for a card hidden from friends", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...card, visibleToFriends: false });
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual(notFound);
  });
});

describe("getOwnedDraft", () => {
  const draft: DraftCard = {
    id: "draft-1",
    ownerId: OWNER,
    name: "Ideas",
    gridSize: 3,
    hasFreeSpace: true,
    layout: "SET",
    visibleToFriends: true,
    customFreeSpaceLabel: null,
    squares: [],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: OWNER } as Awaited<
      ReturnType<typeof getUserCheckingRevocation>
    >);
    vi.mocked(getDraft).mockResolvedValue(draft);
  });

  it("returns the owner's draft", async () => {
    await expect(getOwnedDraft(draft.id)).resolves.toEqual({ ok: true, draft });
  });

  it("refuses a signed-out user", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue(null);
    await expect(getOwnedDraft(draft.id)).resolves.toEqual({
      ok: false,
      error: "You need to sign in to do that.",
    });
  });

  it("reports a missing or published card as not found", async () => {
    vi.mocked(getDraft).mockResolvedValue(null);
    await expect(getOwnedDraft(draft.id)).resolves.toEqual({
      ok: false,
      error: "This draft was already published or deleted. Head back to your cards.",
    });
  });

  it("reports someone else's draft as not found", async () => {
    vi.mocked(getUserCheckingRevocation).mockResolvedValue({ uid: VIEWER } as Awaited<
      ReturnType<typeof getUserCheckingRevocation>
    >);
    await expect(getOwnedDraft(draft.id)).resolves.toEqual({
      ok: false,
      error: "This draft was already published or deleted. Head back to your cards.",
    });
  });
});

const HIDDEN_LABEL = "Secret surprise party";

const hiddenCard: Card = {
  ...card,
  squares: [
    {
      id: "sq-0",
      position: 0,
      label: HIDDEN_LABEL,
      kind: "COUNTER",
      goal: 3,
      isFreeSpace: false,
      isCustomFreeSpace: true,
      hiddenFromFriends: true,
    },
    { id: "sq-1", position: 1, label: "Run", kind: "CHECK", goal: 1, isFreeSpace: false },
  ],
};

const redactedSquares = [
  { ...hiddenCard.squares[0], label: "", isRedacted: true },
  hiddenCard.squares[1],
];

describe("redactCardForFriend", () => {
  it("blanks hidden labels, marks them redacted and keeps everything else", () => {
    const redacted = redactCardForFriend(hiddenCard);
    expect(redacted).toEqual({ ...hiddenCard, squares: redactedSquares });
    expect(JSON.stringify(redacted)).not.toContain(HIDDEN_LABEL);
  });

  it("doesn't mutate its input", () => {
    const input = structuredClone(hiddenCard);
    redactCardForFriend(input);
    expect(input).toEqual(hiddenCard);
  });

  it("leaves squares without the flag untouched", () => {
    const visible = { ...card, squares: [hiddenCard.squares[1]] };
    const redacted = redactCardForFriend(visible);
    expect(redacted).toStrictEqual(visible);
    expect(redacted.squares[0]).not.toHaveProperty("isRedacted");
  });
});

describe("hidden squares at the access boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getUser).mockResolvedValue({ uid: VIEWER } as Awaited<ReturnType<typeof getUser>>);
    vi.mocked(getCard).mockResolvedValue(hiddenCard);
    vi.mocked(areFriends).mockResolvedValue(true);
  });

  it("redacts the friend page's card", async () => {
    const result = await getFriendCardOrNotFound(OWNER, card.id);
    expect(result.squares).toEqual(redactedSquares);
    expect(JSON.stringify(result)).not.toContain(HIDDEN_LABEL);
  });

  it("redacts a friend's action read", async () => {
    const result = await getFriendCard(OWNER, card.id);
    expect(result).toEqual({ ok: true, card: { ...hiddenCard, squares: redactedSquares } });
    expect(JSON.stringify(result)).not.toContain(HIDDEN_LABEL);
  });

  it("gives the owner the full card", async () => {
    vi.mocked(getUser).mockResolvedValue({ uid: OWNER } as Awaited<ReturnType<typeof getUser>>);
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual({ ok: true, card: hiddenCard });
  });
});
