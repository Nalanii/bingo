import { randomInt } from "node:crypto";
import type { DocumentData, Timestamp } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { cardInvitesRef } from "@/lib/firestore/card-invites";
import { generateFriendCode } from "@/lib/friends/code";
import { resolveAvatarUrl } from "@/lib/firestore/profiles";

/** The public face of a profile — what a friend (or someone holding your code) gets to see. */
export interface PublicProfile {
  uid: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface Friend extends PublicProfile {
  since: Date;
}

/** How many fresh codes to try before giving up; a clash at 31^8 is already vanishingly rare. */
const MAX_CODE_ATTEMPTS = 5;

/** Transaction result meaning "no profile doc", as distinct from null, which means "code taken, retry". */
const NO_PROFILE = Symbol("no-profile");

export function profileRef(uid: string) {
  return db.collection("profiles").doc(uid);
}

export function friendRef(uid: string, friendUid: string) {
  return profileRef(uid).collection("friends").doc(friendUid);
}

function friendCodeRef(code: string) {
  return db.collection("friendCodes").doc(code);
}

/**
 * Returns the user's friend code, minting one on first use. The code lives on
 * `profiles/{uid}.friendCode`, with a `friendCodes/{code}` lookup doc pointing
 * back at the uid. Both are written in one transaction that first checks the
 * lookup doc is free, so two users can never share a code.
 *
 * Returns null, writing nothing, when the profile doc doesn't exist. Pages call
 * this under the cheap `getUser` verify, so a deleted account's still-unexpired
 * session must not be able to recreate its profile or claim a code.
 */
export async function ensureFriendCode(uid: string): Promise<string | null> {
  const existing = (await profileRef(uid).get()).get("friendCode");
  if (typeof existing === "string") return existing;

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const candidate = generateFriendCode(randomInt);
    const code = await db.runTransaction(async (transaction) => {
      const [profile, codeDoc] = await transaction.getAll(
        profileRef(uid),
        friendCodeRef(candidate),
      );
      if (!profile.exists) return NO_PROFILE;
      // A concurrent request (e.g. two tabs) may have minted one already.
      const current = profile.get("friendCode");
      if (typeof current === "string") return current;
      if (codeDoc.exists) return null;

      transaction.create(friendCodeRef(candidate), { uid, createdAt: new Date() });
      transaction.set(profileRef(uid), { friendCode: candidate }, { merge: true });
      return candidate;
    });
    if (code === NO_PROFILE) return null;
    if (code) return code;
  }

  throw new Error("ensureFriendCode: couldn't find a free friend code");
}

/** Resolves a (normalized) friend code to its owner's uid, or null if no one has it. */
export async function getUidForFriendCode(code: string): Promise<string | null> {
  const doc = await friendCodeRef(code).get();
  const uid = doc.exists ? doc.get("uid") : undefined;
  return typeof uid === "string" ? uid : null;
}

export async function toPublicProfile(
  uid: string,
  data: DocumentData | undefined,
): Promise<PublicProfile> {
  return {
    uid,
    displayName: typeof data?.displayName === "string" ? data.displayName : null,
    avatarUrl: await resolveAvatarUrl(data),
  };
}

/** Reads a user's public profile (name + avatar only — never their email), or null if it doesn't exist. */
export async function getPublicProfile(uid: string): Promise<PublicProfile | null> {
  const doc = await profileRef(uid).get();
  return doc.exists ? toPublicProfile(uid, doc.data()) : null;
}

/** Whether `uid` has `otherUid` as a friend. Friendships are mutual, so one side is enough. */
export async function areFriends(uid: string, otherUid: string): Promise<boolean> {
  if (uid === otherUid) return false;
  return (await friendRef(uid, otherUid).get()).exists;
}

/**
 * Makes two users friends with each other — there's no request/accept step,
 * so both `profiles/{uid}/friends/{otherUid}` docs are written together.
 * Returns false (and changes nothing) if they were already friends, so the
 * original `since` date is kept.
 */
export async function addFriendship(uid: string, otherUid: string): Promise<boolean> {
  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(friendRef(uid, otherUid));
    if (existing.exists) return false;

    const since = new Date();
    transaction.set(friendRef(uid, otherUid), { since });
    transaction.set(friendRef(otherUid, uid), { since });
    return true;
  });
}

/**
 * Ends a friendship on both sides at once, along with any pending card
 * invitations between the two, so none can outlive it.
 */
export async function removeFriendship(uid: string, otherUid: string): Promise<void> {
  await db.runTransaction(async (transaction) => {
    const [received, sent] = await Promise.all([
      transaction.get(cardInvitesRef(uid).where("fromUid", "==", otherUid)),
      transaction.get(cardInvitesRef(otherUid).where("fromUid", "==", uid)),
    ]);
    for (const invite of [...received.docs, ...sent.docs]) transaction.delete(invite.ref);
    transaction.delete(friendRef(uid, otherUid));
    transaction.delete(friendRef(otherUid, uid));
  });
}

/** Lists the uids of a user's friends — no profile reads, unlike `listFriends`. */
export async function listFriendUids(uid: string): Promise<string[]> {
  const snapshot = await profileRef(uid).collection("friends").get();
  return snapshot.docs.map((doc) => doc.id);
}

/** Lists a user's friends with their public profiles, alphabetized by name. */
export async function listFriends(uid: string): Promise<Friend[]> {
  const snapshot = await profileRef(uid).collection("friends").get();
  if (snapshot.empty) return [];

  const profiles = await db.getAll(...snapshot.docs.map((doc) => profileRef(doc.id)));
  const profilesByUid = new Map(profiles.map((profile) => [profile.id, profile.data()]));

  const friends = await Promise.all(
    snapshot.docs.map(async (doc) => ({
      ...(await toPublicProfile(doc.id, profilesByUid.get(doc.id))),
      since: (doc.get("since") as Timestamp).toDate(),
    })),
  );
  return friends.sort((a, b) => (a.displayName ?? "").localeCompare(b.displayName ?? ""));
}
