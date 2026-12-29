"use server";

import { getUserCheckingRevocation } from "@/lib/auth";
import { ARCHIVED_CARD_ERROR } from "@/lib/cards/access";
import { shareCard, type ShareCardOutcome } from "@/lib/firestore/card-sharing";
import { listFriends, type PublicProfile } from "@/lib/firestore/friends";
import { FIRESTORE_BATCH_LIMIT, isDocId } from "@/lib/firestore/shared";

export type ShareFriendsResult =
  { ok: true; friends: PublicProfile[] } | { ok: false; error: string };

export type ShareCardCopyResult = { ok: true } | { ok: false; error: string };

const SIGNED_OUT_ERROR = "You need to sign in to do that.";
const NOT_FRIENDS_ERROR = "You can only share with friends.";

const SHARE_ERRORS: Record<Exclude<ShareCardOutcome, "shared">, string> = {
  "card-not-found": "Card not found.",
  archived: ARCHIVED_CARD_ERROR,
  "not-friends": NOT_FRIENDS_ERROR,
};

/** Lists the current user's friends, for picking who to share a card with. */
export async function loadShareFriends(): Promise<ShareFriendsResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGNED_OUT_ERROR };
  }

  try {
    const friends = await listFriends(user.uid);
    return {
      ok: true,
      friends: friends.map(({ uid, displayName, avatarUrl }) => ({ uid, displayName, avatarUrl })),
    };
  } catch (error) {
    console.error("loadShareFriends: failed to list friends", error);
    return { ok: false, error: "Something went wrong loading your friends. Try again." };
  }
}

/** Invites the picked friends to copy one of the current user's cards. */
export async function shareCardCopy(
  cardId: string,
  friendUids: string[],
): Promise<ShareCardCopyResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGNED_OUT_ERROR };
  }

  if (!isDocId(cardId)) {
    return { ok: false, error: SHARE_ERRORS["card-not-found"] };
  }
  if (!Array.isArray(friendUids) || friendUids.length === 0) {
    return { ok: false, error: "Pick at least one friend." };
  }
  if (friendUids.length > FIRESTORE_BATCH_LIMIT || !friendUids.every(isDocId)) {
    return { ok: false, error: NOT_FRIENDS_ERROR };
  }

  try {
    const outcome = await shareCard(user.uid, cardId, [...new Set(friendUids)]);
    return outcome === "shared" ? { ok: true } : { ok: false, error: SHARE_ERRORS[outcome] };
  } catch (error) {
    console.error("shareCardCopy: failed to share card", error);
    return { ok: false, error: "Something went wrong sharing your card. Try again." };
  }
}
