import { db } from "@/lib/firebase/admin";
import { redactCardForFriend } from "@/lib/cards/access";
import { isCardArchived } from "@/lib/cards/archive";
import { buildCardCopy } from "@/lib/cards/copy";
import { cardInviteRef, cardInvitesRef } from "@/lib/firestore/card-invites";
import { createCard, createDraft, toCard, type Card } from "@/lib/firestore/cards";
import {
  friendRef,
  profileRef,
  toPublicProfile,
  type PublicProfile,
} from "@/lib/firestore/friends";

/** A pending invitation as its recipient sees it. Deliberately carries no squares. */
export interface CardInvite {
  cardId: string;
  cardName: string;
  gridSize: number;
  sender: PublicProfile;
}

export type ShareCardOutcome = "shared" | "card-not-found" | "archived" | "not-friends";

export type AcceptInviteOutcome =
  | { status: "created"; cardId: string; isDraft: boolean }
  | { status: "no-invite" }
  | { status: "unavailable" };

function cardRef(cardId: string) {
  return db.collection("cards").doc(cardId);
}

/** Whether an invitation from `fromUid` can still be accepted. */
function canAcceptInvite(card: Card | null, fromUid: string, isFriend: boolean): card is Card {
  return (
    card !== null &&
    card.ownerId === fromUid &&
    card.status !== "DRAFT" &&
    !isCardArchived(card) &&
    isFriend
  );
}

/**
 * Invites friends to copy one of the owner's finished, unarchived cards. All or
 * nothing: if any recipient isn't a friend, no invitation is written.
 */
export async function shareCard(
  ownerUid: string,
  cardId: string,
  friendUids: string[],
): Promise<ShareCardOutcome> {
  return db.runTransaction(async (transaction) => {
    const [cardDoc, ...friendDocs] = await transaction.getAll(
      cardRef(cardId),
      ...friendUids.map((friendUid) => friendRef(ownerUid, friendUid)),
    );
    const card = toCard(cardDoc);
    if (!card || card.ownerId !== ownerUid || card.status === "DRAFT") return "card-not-found";
    if (isCardArchived(card)) return "archived";
    if (!friendDocs.every((doc) => doc.exists)) return "not-friends";

    const createdAt = new Date();
    for (const friendUid of friendUids) {
      transaction.set(cardInviteRef(friendUid, cardId), { fromUid: ownerUid, createdAt });
    }
    return "shared";
  });
}

/**
 * Turns an invitation into the recipient's own copy of the card as it is now.
 * The copy is created and the invitation removed in one transaction, so a
 * repeated request can't make a second copy. A stale invitation is removed.
 */
export async function acceptCardInvite(uid: string, cardId: string): Promise<AcceptInviteOutcome> {
  const inviteRef = cardInviteRef(uid, cardId);

  return db.runTransaction<AcceptInviteOutcome>(async (transaction) => {
    const invite = await transaction.get(inviteRef);
    if (!invite.exists) return { status: "no-invite" };

    const fromUid = invite.get("fromUid") as string;
    const [cardDoc, friendDoc] = await transaction.getAll(cardRef(cardId), friendRef(uid, fromUid));
    const card = toCard(cardDoc);
    if (!canAcceptInvite(card, fromUid, friendDoc.exists)) {
      transaction.delete(inviteRef);
      return { status: "unavailable" };
    }

    const copy = buildCardCopy(redactCardForFriend(card));
    const newCardId =
      copy.kind === "card"
        ? await createCard({ ownerId: uid, ...copy.fields }, transaction)
        : await createDraft(uid, copy.fields, transaction);
    transaction.delete(inviteRef);
    return { status: "created", cardId: newCardId, isDraft: copy.kind === "draft" };
  });
}

/** Lists the invitations a user can still accept, newest first. */
export async function listCardInvites(uid: string): Promise<CardInvite[]> {
  const snapshot = await cardInvitesRef(uid).orderBy("createdAt", "desc").get();
  if (snapshot.empty) return [];

  const invites = snapshot.docs.map((doc) => ({
    cardId: doc.id,
    fromUid: doc.get("fromUid") as string,
  }));
  const senderUids = [...new Set(invites.map((invite) => invite.fromUid))];
  const [cardDocs, profileDocs, friendDocs] = await Promise.all([
    db.getAll(...invites.map((invite) => cardRef(invite.cardId))),
    db.getAll(...senderUids.map((senderUid) => profileRef(senderUid))),
    db.getAll(...senderUids.map((senderUid) => friendRef(uid, senderUid))),
  ]);

  const senders = new Map(
    await Promise.all(
      senderUids.map(async (senderUid, i) => {
        const profile = await toPublicProfile(senderUid, profileDocs[i].data());
        return [senderUid, { profile, isFriend: friendDocs[i].exists }] as const;
      }),
    ),
  );

  return invites.flatMap(({ cardId, fromUid }, i) => {
    const card = toCard(cardDocs[i]);
    const sender = senders.get(fromUid)!;
    if (!canAcceptInvite(card, fromUid, sender.isFriend)) return [];
    return [{ cardId, cardName: card.name, gridSize: card.gridSize, sender: sender.profile }];
  });
}
