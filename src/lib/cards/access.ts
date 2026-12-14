import { notFound, redirect } from "next/navigation";
import { getUser, getUserCheckingRevocation } from "@/lib/auth";
import { getCard, type Card } from "@/lib/firestore/cards";
import { areFriends } from "@/lib/firestore/friends";

/**
 * Resolves the current user's owned card for a Server Component page, or
 * redirects/404s. `getUser` and `getCard` don't depend on each other, so
 * they run concurrently rather than as two sequential round-trips.
 *
 * Unauthenticated visitors redirect to `/`. A missing card and a card owned
 * by someone else both 404, so a guessed id can't be used to confirm
 * another user's card exists.
 */
export async function getOwnedCardOrNotFound(cardId: string): Promise<Card> {
  const [user, card] = await Promise.all([getUser(), getCard(cardId)]);
  if (!user) redirect("/");
  if (!card || card.ownerId !== user.uid) notFound();

  return card;
}

/**
 * Whether a viewer may see a card read-only: always for its owner, otherwise
 * only for the owner's friends, and only while the owner keeps it visible to
 * friends. Pure so the rule is unit-tested in one place.
 */
export function canViewCard(
  card: Pick<Card, "ownerId" | "visibleToFriends">,
  viewerUid: string,
  viewerIsOwnersFriend: boolean,
): boolean {
  if (card.ownerId === viewerUid) return true;
  return viewerIsOwnersFriend && card.visibleToFriends;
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
 * The owner is sent to their own (editable) play view instead.
 */
export async function getFriendCardOrNotFound(friendUid: string, cardId: string): Promise<Card> {
  const user = await getUser();
  if (!user) redirect("/");

  const [card, isFriend] = await loadCardAndFriendship(user.uid, friendUid, cardId);
  if (!card || card.ownerId !== friendUid) notFound();
  if (card.ownerId === user.uid) redirect(`/dashboard/cards/${card.id}/play`);
  if (!canViewCard(card, user.uid, isFriend)) notFound();

  return card;
}

export type CardAccessResult = { ok: true; card: Card } | { ok: false; error: string };
export type OwnedCardResult = CardAccessResult;

/**
 * Resolves the current user's owned card for a Server Action, or an error
 * the caller can branch on. Used by the Server Actions that write and by the
 * read-only export-image GET route, so it checks the session hasn't been
 * revoked (a Firebase Auth round trip, even for the route). The user lookup and `getCard`
 * don't depend on each other, so they run concurrently rather than as two
 * sequential round-trips.
 */
export async function getOwnedCard(cardId: string): Promise<OwnedCardResult> {
  const [user, card] = await Promise.all([getUserCheckingRevocation(), getCard(cardId)]);
  if (!user) {
    return { ok: false, error: "You need to sign in to do that." };
  }

  if (!card || card.ownerId !== user.uid) {
    return { ok: false, error: "Card not found." };
  }

  return { ok: true, card };
}

/**
 * Resolves a friend's card for a read-only Server Action, or an error the
 * caller can branch on. Every failure (signed out, missing card, card not
 * owned by `friendUid`, non-friend, hidden from friends) returns the same
 * generic error, so the action can't be used to probe whether a card exists.
 * The owner may call it on their own card; that's a harmless read.
 */
export async function getFriendCard(friendUid: string, cardId: string): Promise<CardAccessResult> {
  const notFound = { ok: false, error: "Card not found." } as const;

  const user = await getUser();
  if (!user) return notFound;

  const [card, isFriend] = await loadCardAndFriendship(user.uid, friendUid, cardId);
  if (!card || card.ownerId !== friendUid) return notFound;
  if (!canViewCard(card, user.uid, isFriend)) return notFound;

  return { ok: true, card };
}
