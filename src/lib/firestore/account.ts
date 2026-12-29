import { adminAuth, db } from "@/lib/firebase/admin";
import { deleteAllProfilePhotos } from "@/lib/firebase/storage";
import { deleteCard, FIRESTORE_BATCH_LIMIT } from "@/lib/firestore/cards";
import { listFriendUids, removeFriendship } from "@/lib/firestore/friends";

export interface AccountDeletionSummary {
  cardCount: number;
  friendCount: number;
}

/** Counts what deleting the account would remove, for the confirmation dialog. */
export async function getAccountDeletionSummary(uid: string): Promise<AccountDeletionSummary> {
  const [cards, friends] = await Promise.all([
    db.collection("cards").where("ownerId", "==", uid).count().get(),
    db.collection("profiles").doc(uid).collection("friends").count().get(),
  ]);
  return { cardCount: cards.data().count, friendCount: friends.data().count };
}

/** Runs an Auth call, treating "user already gone" (an earlier run got there first) as success. */
async function ignoreUserNotFound(call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (error) {
    if ((error as { code?: string }).code !== "auth/user-not-found") throw error;
  }
}

/**
 * Permanently deletes a user's account and everything stored for it: cards,
 * friend-code lookups, friendships, profile pictures, the profile, and finally
 * the Auth user. Each step is awaited before the next, and the Auth user goes
 * last so a failure part-way leaves the user able to sign in and retry. Safe to
 * rerun after a partial failure.
 *
 * Card invitations need no step of their own: `deleteCard` and
 * `removeFriendship` clear the ones the user sent, and the recursive profile
 * delete clears the ones they received.
 */
export async function deleteAccount(uid: string): Promise<void> {
  if (!uid || uid.includes("/")) {
    throw new Error("deleteAccount: invalid uid");
  }

  const cards = await db.collection("cards").where("ownerId", "==", uid).get();
  for (const card of cards.docs) {
    await deleteCard(card.id);
  }

  // Friend-code lookups go before friendships: adding a friend needs the
  // lookup, so once it's gone no new friendship can appear mid-deletion.
  // Query by uid rather than reading the profile's friendCode, so a lookup left
  // behind by an earlier run that already removed the profile is still found.
  const codes = await db.collection("friendCodes").where("uid", "==", uid).get();
  for (let start = 0; start < codes.docs.length; start += FIRESTORE_BATCH_LIMIT) {
    const batch = db.batch();
    codes.docs.slice(start, start + FIRESTORE_BATCH_LIMIT).forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }

  for (const friendUid of await listFriendUids(uid)) {
    await removeFriendship(uid, friendUid);
  }

  await deleteAllProfilePhotos(uid);
  await db.recursiveDelete(db.collection("profiles").doc(uid));

  await ignoreUserNotFound(() => adminAuth.revokeRefreshTokens(uid));
  await ignoreUserNotFound(() => adminAuth.deleteUser(uid));
}
