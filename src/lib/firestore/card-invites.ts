import { db } from "@/lib/firebase/admin";
import { FIRESTORE_BATCH_LIMIT } from "@/lib/firestore/shared";

// A pending invitation to copy a card lives at profiles/{recipientUid}/cardInvites/{cardId}.

export function cardInvitesRef(uid: string) {
  return db.collection("profiles").doc(uid).collection("cardInvites");
}

export function cardInviteRef(uid: string, cardId: string) {
  return cardInvitesRef(uid).doc(cardId);
}

/** Removes a card's pending invitations. Only the owner's friends can hold one. */
export async function deleteInvitesForCard(cardId: string, friendUids: string[]): Promise<void> {
  for (let start = 0; start < friendUids.length; start += FIRESTORE_BATCH_LIMIT) {
    const batch = db.batch();
    friendUids
      .slice(start, start + FIRESTORE_BATCH_LIMIT)
      .forEach((uid) => batch.delete(cardInviteRef(uid, cardId)));
    await batch.commit();
  }
}

/** Declines: removes one invitation. A missing one is fine. */
export async function deleteCardInvite(uid: string, cardId: string): Promise<void> {
  await cardInviteRef(uid, cardId).delete();
}
