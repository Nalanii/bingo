import { notFound, redirect } from "next/navigation";
import { getUser, getUserCheckingRevocation } from "@/lib/auth";
import { getCard, getDraft, type Card, type DraftCard, type Square } from "@/lib/firestore/cards";
import { isCardArchived } from "@/lib/cards/archive";
import { STALE_DRAFT_ERROR } from "@/lib/cards/drafts";
import { areFriends } from "@/lib/firestore/friends";

/**
 * Resolves the current user's owned card for a Server Component page, or
 * redirects/404s. `getUser` and `getCard` don't depend on each other, so
 * they run concurrently rather than as two sequential round-trips.
 *
 * Unauthenticated visitors redirect to `/`. A missing card and a card owned
 * by someone else both 404, so a guessed id can't be used to confirm
 * another user's card exists. The owner's draft redirects to the draft
 * builder, since a draft can't be played, edited or exported.
 */
export async function getOwnedCardOrNotFound(cardId: string): Promise<Card> {
  const [user, card] = await Promise.all([getUser(), getCard(cardId)]);
  if (!user) redirect("/");
  if (!card || card.ownerId !== user.uid) notFound();
  if (card.status === "DRAFT") redirect(`/dashboard/cards/${card.id}/draft`);

  return card;
}

/**
 * Resolves the current user's draft for the draft builder page, or
 * redirects/404s. Signed-out visitors redirect to `/`. If the id is an
 * ACTIVE card the user owns, they're sent to its play view; a missing card,
 * someone else's card and someone else's draft all 404.
 */
export async function getOwnedDraftOrNotFound(cardId: string): Promise<DraftCard> {
  const [user, draft] = await Promise.all([getUser(), getDraft(cardId)]);
  if (!user) redirect("/");

  if (!draft) {
    const card = await getCard(cardId);
    if (card && card.ownerId === user.uid && card.status === "ACTIVE") {
      redirect(`/dashboard/cards/${cardId}/play`);
    }
    notFound();
  }
  if (draft.ownerId !== user.uid) notFound();

  return draft;
}

/**
 * Whether a viewer may see a card read-only: always for its owner, otherwise
 * only for the owner's friends, and only while the owner keeps it visible to
 * friends. A draft is never shown to anyone, owner included (the owner edits
 * it in the draft builder). Pure so the rule is unit-tested in one place.
 */
export function canViewCard(
  card: Pick<Card, "ownerId" | "visibleToFriends" | "status">,
  viewerUid: string,
  viewerIsOwnersFriend: boolean,
): boolean {
  if (card.status === "DRAFT") return false;
  if (card.ownerId === viewerUid) return true;
  return viewerIsOwnersFriend && card.visibleToFriends;
}

/**
 * Strips what a friend mustn't see: each square hidden from friends loses its
 * label and is marked `isRedacted`. Everything progress is computed from stays.
 * Returns a copy; the input is left alone.
 */
export function redactCardForFriend<T extends { squares: Square[] }>(card: T): T {
  return {
    ...card,
    squares: card.squares.map((square) =>
      square.hiddenFromFriends ? { ...square, label: "", isRedacted: true } : square,
    ),
  };
}

/**
 * Reads the card and the viewer's friendship with `friendUid` together.
 * `friendUid` comes from the URL, so it's known before the card loads and the
 * two reads don't need to wait on each other. The friendship only counts if
 * the card really belongs to `friendUid`, which callers check first. Skipped
 * (false) for the viewer's own uid: the owner needs no friendship.
 */
function loadCardAndFriendship(
  viewerUid: string,
  friendUid: string,
  cardId: string,
): Promise<[Card | null, boolean]> {
  return Promise.all([
    getCard(cardId),
    friendUid === viewerUid ? false : areFriends(viewerUid, friendUid),
  ]);
}

/**
 * Resolves a friend's card for the read-only view page, or redirects/404s.
 * `friendUid` comes from the URL, so the card must actually belong to them.
 * A missing card, a card that isn't theirs, a non-friend, and a card hidden
 * from friends all 404 alike, so none of them leak that the card exists.
 * The owner is sent to their own (editable) play view instead, so the returned
 * card is always redacted (see `redactCardForFriend`).
 */
export async function getFriendCardOrNotFound(friendUid: string, cardId: string): Promise<Card> {
  const user = await getUser();
  if (!user) redirect("/");

  const [card, isFriend] = await loadCardAndFriendship(user.uid, friendUid, cardId);
  if (!card || card.ownerId !== friendUid) notFound();
  if (card.ownerId === user.uid) redirect(`/dashboard/cards/${card.id}/play`);
  if (!canViewCard(card, user.uid, isFriend)) notFound();

  return redactCardForFriend(card);
}

export type CardAccessResult = { ok: true; card: Card } | { ok: false; error: string };
export type OwnedCardResult = CardAccessResult;

/** The error every write to an archived (view-only) card returns. */
export const ARCHIVED_CARD_ERROR = "This card is archived.";

/**
 * Resolves the current user's owned card for a Server Action, or an error
 * the caller can branch on. This is the read-only owner check (signed in,
 * owns it, not a draft): archived cards pass. Used by the export-image GET
 * route, `deleteCard` and `unarchiveCard`; writes that an archived card must
 * refuse use `getOwnedWritableCard`. It checks the session hasn't been
 * revoked (a Firebase Auth round trip, even for the route). The user lookup
 * and `getCard` don't depend on each other, so they run concurrently rather
 * than as two sequential round-trips.
 */
export async function getOwnedCard(cardId: string): Promise<OwnedCardResult> {
  const [user, card] = await Promise.all([getUserCheckingRevocation(), getCard(cardId)]);
  if (!user) {
    return { ok: false, error: "You need to sign in to do that." };
  }

  if (!card || card.ownerId !== user.uid) {
    return { ok: false, error: "Card not found." };
  }

  if (card.status === "DRAFT") {
    return { ok: false, error: "This card is still a draft." };
  }

  return { ok: true, card };
}

/**
 * Like `getOwnedCard`, but also refuses an archived card, since archived
 * cards are view only. Used by Server Actions that change a card.
 */
export async function getOwnedWritableCard(cardId: string): Promise<OwnedCardResult> {
  const resolved = await getOwnedCard(cardId);
  if (resolved.ok && isCardArchived(resolved.card)) {
    return { ok: false, error: ARCHIVED_CARD_ERROR };
  }
  return resolved;
}

export type OwnedDraftResult = { ok: true; draft: DraftCard } | { ok: false; error: string };

/**
 * Resolves the current user's draft for a Server Action. A missing draft,
 * someone else's, and a published card all return the same stale-draft error,
 * which leaks nothing about whether the id exists.
 */
export async function getOwnedDraft(cardId: string): Promise<OwnedDraftResult> {
  const [user, draft] = await Promise.all([getUserCheckingRevocation(), getDraft(cardId)]);
  if (!user) {
    return { ok: false, error: "You need to sign in to do that." };
  }

  if (!draft || draft.ownerId !== user.uid) {
    return { ok: false, error: STALE_DRAFT_ERROR };
  }

  return { ok: true, draft };
}

/**
 * Resolves a friend's card for a read-only Server Action, or an error the
 * caller can branch on. Every failure (signed out, missing card, card not
 * owned by `friendUid`, non-friend, hidden from friends) returns the same
 * generic error, so the action can't be used to probe whether a card exists.
 * The owner may call it on their own card; that's a harmless read, and they
 * get the full card. Anyone else gets it redacted (see `redactCardForFriend`).
 */
export async function getFriendCard(friendUid: string, cardId: string): Promise<CardAccessResult> {
  const notFound = { ok: false, error: "Card not found." } as const;

  const user = await getUser();
  if (!user) return notFound;

  const [card, isFriend] = await loadCardAndFriendship(user.uid, friendUid, cardId);
  if (!card || card.ownerId !== friendUid) return notFound;
  if (!canViewCard(card, user.uid, isFriend)) return notFound;

  return { ok: true, card: card.ownerId === user.uid ? card : redactCardForFriend(card) };
}
