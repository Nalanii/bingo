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
vi.mock("@/lib/firestore/cards", () => ({ getCard: vi.fn() }));
vi.mock("@/lib/firestore/friends", () => ({ areFriends: vi.fn() }));

import { getUser } from "@/lib/auth";
import { getCard, type Card } from "@/lib/firestore/cards";
import { areFriends } from "@/lib/firestore/friends";
import { canViewCard, getFriendCard, getFriendCardOrNotFound } from "./access";

const OWNER = "owner-1";
const VIEWER = "viewer-1";

const card: Card = {
  id: "card-1",
  ownerId: OWNER,
  name: "2026 goals",
  gridSize: 3,
  hasFreeSpace: false,
  layout: "SET",
  squares: [],
  visibleToFriends: true,
};

describe("canViewCard", () => {
  it("always lets the owner see their own card, even when hidden", () => {
    expect(canViewCard({ ownerId: OWNER, visibleToFriends: false }, OWNER, false)).toBe(true);
  });

  it("lets a friend see a card that's visible to friends", () => {
    expect(canViewCard({ ownerId: OWNER, visibleToFriends: true }, VIEWER, true)).toBe(true);
  });

  it("hides a card from friends when the owner turned visibility off", () => {
    expect(canViewCard({ ownerId: OWNER, visibleToFriends: false }, VIEWER, true)).toBe(false);
  });

  it("never shows a card to someone who isn't the owner's friend", () => {
    expect(canViewCard({ ownerId: OWNER, visibleToFriends: true }, VIEWER, false)).toBe(false);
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

  it("returns a generic error for a card hidden from friends", async () => {
    vi.mocked(getCard).mockResolvedValue({ ...card, visibleToFriends: false });
    await expect(getFriendCard(OWNER, card.id)).resolves.toEqual(notFound);
  });
});
