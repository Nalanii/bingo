// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", async () => ({
  db: (await import("@/test/fake-firestore")).fake.db,
}));
vi.mock("@/lib/auth", () => ({ getUser: vi.fn(), getUserCheckingRevocation: vi.fn() }));
vi.mock("@/lib/firebase/storage", () => ({
  getProfilePhotoSignedUrl: vi.fn(),
  deleteAllCompletionPhotos: vi.fn(),
}));

import { fake } from "@/test/fake-firestore";
import { acceptCardInvite, listCardInvites, shareCard } from "./card-sharing";

const OWNER = "owner";
const PAL = "pal";
const BUDDY = "buddy";

const invitePath = (uid: string, cardId = "c1") => `profiles/${uid}/cardInvites/${cardId}`;

function makeSquares(hidden = false) {
  return ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((label, position) => ({
    id: `sq-${position}`,
    position,
    label,
    kind: "CHECK",
    goal: 1,
    isFreeSpace: false,
    ...(hidden && position === 0 && { label: "top secret", hiddenFromFriends: true }),
  }));
}

function seedCard(overrides: Record<string, unknown> = {}, id = "c1") {
  fake.docs.set(`cards/${id}`, {
    ownerId: OWNER,
    name: "Goals",
    gridSize: 3,
    hasFreeSpace: false,
    layout: "SET",
    squares: makeSquares(),
    visibleToFriends: false,
    ...overrides,
  });
}

function befriend(a: string, b: string) {
  fake.docs.set(`profiles/${a}/friends/${b}`, { since: new Date() });
  fake.docs.set(`profiles/${b}/friends/${a}`, { since: new Date() });
}

function seedInvite(uid = PAL, cardId = "c1", createdAt = new Date()) {
  fake.docs.set(invitePath(uid, cardId), { fromUid: OWNER, createdAt });
}

const createdCards = () =>
  [...fake.docs.entries()].filter(([path]) => path.startsWith("cards/auto-"));

/** Every state in which an invitation can no longer be accepted. */
const UNAVAILABLE: [string, () => void][] = [
  ["the card is gone", () => void fake.docs.delete("cards/c1")],
  ["the card is a draft", () => seedCard({ status: "DRAFT" })],
  ["the card is archived", () => seedCard({ archivedAt: { toDate: () => new Date() } })],
  ["the card is someone else's", () => seedCard({ ownerId: "stranger" })],
  [
    "they are no longer friends",
    () => {
      fake.docs.delete(`profiles/${PAL}/friends/${OWNER}`);
      fake.docs.delete(`profiles/${OWNER}/friends/${PAL}`);
    },
  ],
];

beforeEach(() => {
  fake.reset();
  fake.docs.set(`profiles/${OWNER}`, { displayName: "Olive", email: "olive@example.com" });
  seedCard();
  befriend(OWNER, PAL);
  befriend(OWNER, BUDDY);
});

describe("shareCard", () => {
  it("invites each friend and leaves the card as it was", async () => {
    const card = { ...fake.docs.get("cards/c1") };

    await expect(shareCard(OWNER, "c1", [PAL, BUDDY])).resolves.toBe("shared");

    for (const uid of [PAL, BUDDY]) {
      expect(fake.docs.get(invitePath(uid))).toEqual({
        fromUid: OWNER,
        createdAt: expect.any(Date),
      });
    }
    expect(fake.docs.get("cards/c1")).toEqual(card);
  });

  it.each([
    ["card-not-found", "missing", () => void fake.docs.delete("cards/c1")],
    ["card-not-found", "someone else's", () => seedCard({ ownerId: "stranger" })],
    ["card-not-found", "a draft", () => seedCard({ status: "DRAFT" })],
    ["archived", "archived", () => seedCard({ archivedAt: { toDate: () => new Date() } })],
  ])("returns %s when the card is %s", async (outcome, _why, arrange) => {
    arrange();

    await expect(shareCard(OWNER, "c1", [PAL])).resolves.toBe(outcome);
    expect(fake.docs.has(invitePath(PAL))).toBe(false);
  });

  it("writes nothing when any recipient isn't a friend", async () => {
    await expect(shareCard(OWNER, "c1", [PAL, "stranger"])).resolves.toBe("not-friends");

    expect(fake.docs.has(invitePath(PAL))).toBe(false);
    expect(fake.docs.has(invitePath("stranger"))).toBe(false);
  });
});

describe("acceptCardInvite", () => {
  it("creates the recipient's own card and removes the invitation", async () => {
    seedInvite();

    const outcome = await acceptCardInvite(PAL, "c1");

    const [[path, copy]] = createdCards();
    expect(outcome).toEqual({ status: "created", cardId: path.slice(6), isDraft: false });
    expect(copy).toMatchObject({ ownerId: PAL, name: "Goals", visibleToFriends: true });
    expect(copy.status).toBeUndefined();
    expect(fake.docs.has(invitePath(PAL))).toBe(false);
  });

  it("creates a draft, without the label, when a square is hidden", async () => {
    seedCard({ squares: makeSquares(true) });
    seedInvite();

    const outcome = await acceptCardInvite(PAL, "c1");

    expect(outcome).toMatchObject({ status: "created", isDraft: true });
    const [[, copy]] = createdCards();
    expect(copy).toMatchObject({ ownerId: PAL, status: "DRAFT", layout: "RANDOM" });
    expect(JSON.stringify(copy)).not.toContain("top secret");
  });

  it("copies the card as it is when accepted", async () => {
    seedInvite();
    seedCard({ name: "Renamed" });

    await acceptCardInvite(PAL, "c1");

    expect(createdCards()[0][1].name).toBe("Renamed");
  });

  it("makes only one copy when accepted twice", async () => {
    seedInvite();

    await acceptCardInvite(PAL, "c1");

    await expect(acceptCardInvite(PAL, "c1")).resolves.toEqual({ status: "no-invite" });
    expect(createdCards()).toHaveLength(1);
  });

  // A card written outside the transaction would survive the failed commit.
  it.each([
    ["card", false],
    ["draft", true],
  ])("leaves no %s behind when the commit fails", async (_kind, hidden) => {
    seedCard({ squares: makeSquares(hidden) });
    seedInvite();
    fake.failNextCommit();

    await expect(acceptCardInvite(PAL, "c1")).rejects.toThrow("commit failed");

    expect(createdCards()).toHaveLength(0);
    expect(fake.docs.has(invitePath(PAL))).toBe(true);
  });

  it("writes nothing without an invitation", async () => {
    seedInvite(BUDDY);
    const before = new Map(fake.docs);

    await expect(acceptCardInvite(PAL, "c1")).resolves.toEqual({ status: "no-invite" });
    expect(fake.docs).toEqual(before);
  });

  it.each(UNAVAILABLE)("drops the invitation when %s", async (_why, arrange) => {
    seedInvite();
    arrange();

    await expect(acceptCardInvite(PAL, "c1")).resolves.toEqual({ status: "unavailable" });
    expect(fake.docs.has(invitePath(PAL))).toBe(false);
    expect(createdCards()).toHaveLength(0);
  });
});

describe("listCardInvites", () => {
  it("returns an empty list without invitations", async () => {
    await expect(listCardInvites(PAL)).resolves.toEqual([]);
  });

  it("lists newest first with only the invitation's public fields", async () => {
    seedCard({ name: "Newer", squares: makeSquares(true) }, "c2");
    seedInvite(PAL, "c1", new Date("2026-01-01"));
    seedInvite(PAL, "c2", new Date("2026-02-01"));
    const sender = { uid: OWNER, displayName: "Olive", avatarUrl: null };

    await expect(listCardInvites(PAL)).resolves.toStrictEqual([
      { cardId: "c2", cardName: "Newer", gridSize: 3, sender },
      { cardId: "c1", cardName: "Goals", gridSize: 3, sender },
    ]);
  });

  it.each(UNAVAILABLE)("leaves out an invitation when %s", async (_why, arrange) => {
    seedInvite();
    arrange();

    await expect(listCardInvites(PAL)).resolves.toEqual([]);
  });
});
