import { cache } from "react";
import type { DocumentData } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { getProfilePhotoSignedUrl } from "@/lib/firebase/storage";

export interface Profile {
  uid: string;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

/** A user's own profile as shown on their profile page. */
export interface OwnProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  /** The resolved picture URL: custom upload (signed) first, else the provider's. */
  avatarUrl: string | null;
}

function profileRef(uid: string) {
  return db.collection("profiles").doc(uid);
}

/**
 * Decides what a sign-in writes to `profiles/{uid}`. Email and `updatedAt`
 * always refresh; the name and provider avatar refresh only until the user has
 * edited that field themselves (`nameEdited` / `avatarEdited`).
 */
export function signInProfileUpdate(
  existing: DocumentData | undefined,
  claims: Profile,
  now: Date,
): Record<string, unknown> {
  return {
    email: claims.email,
    updatedAt: now,
    ...(existing ? {} : { createdAt: now }),
    ...(existing?.nameEdited === true ? {} : { displayName: claims.displayName }),
    ...(existing?.avatarEdited === true ? {} : { avatarUrl: claims.avatarUrl }),
  };
}

/**
 * Whether `profiles/{uid}` exists, i.e. whether this Firebase Auth user has a
 * Bingoal account yet. Sign-in asks before creating one when it doesn't.
 */
export async function profileExists(uid: string): Promise<boolean> {
  return (await profileRef(uid).get()).exists;
}

/**
 * Creates or updates the `profiles/{uid}` doc from decoded auth claims. The
 * read and write share a transaction, so a sign-in racing a profile edit
 * can't overwrite the edit based on a stale read of the edited flags.
 */
export async function upsertProfile(profile: Profile): Promise<void> {
  const ref = profileRef(profile.uid);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    transaction.set(
      ref,
      signInProfileUpdate(snapshot.exists ? snapshot.data() : undefined, profile, new Date()),
      { merge: true },
    );
  });
}

/**
 * The picture to show for a profile doc: custom upload, else provider URL,
 * else null. If signing the custom upload's URL fails, logs it and returns
 * null so pages fall back to the initial avatar instead of erroring.
 */
export async function resolveAvatarUrl(data: DocumentData | undefined): Promise<string | null> {
  if (typeof data?.avatarPath === "string") {
    try {
      return await getProfilePhotoSignedUrl(data.avatarPath);
    } catch (error) {
      console.error("resolveAvatarUrl: failed to sign profile photo URL", error);
      return null;
    }
  }
  return typeof data?.avatarUrl === "string" ? data.avatarUrl : null;
}

/**
 * Reads the user's own profile; a missing doc yields an all-empty profile.
 * Wrapped in React's `cache()` (like `getUser`) so the header and the page
 * share one read per request.
 */
export const getOwnProfile = cache(async (uid: string): Promise<OwnProfile> => {
  const data = (await profileRef(uid).get()).data();
  return {
    uid,
    email: typeof data?.email === "string" ? data.email : null,
    displayName: typeof data?.displayName === "string" ? data.displayName : null,
    avatarUrl: await resolveAvatarUrl(data),
  };
});

/** Saves the user's chosen name (null clears it) and stops sign-in from overwriting it. */
export async function setDisplayName(uid: string, displayName: string | null): Promise<void> {
  await profileRef(uid).set(
    { displayName, nameEdited: true, updatedAt: new Date() },
    { merge: true },
  );
}

/**
 * Applies `fields` to the profile in a transaction and returns the previous
 * `avatarPath` (or null) so the caller can delete the replaced file.
 */
async function updateAvatarFields(
  uid: string,
  fields: Record<string, unknown>,
): Promise<string | null> {
  const ref = profileRef(uid);
  return db.runTransaction(async (transaction) => {
    const previous = (await transaction.get(ref)).get("avatarPath");
    transaction.set(ref, { ...fields, avatarEdited: true, updatedAt: new Date() }, { merge: true });
    return typeof previous === "string" ? previous : null;
  });
}

/** Points the profile at a newly uploaded picture; returns the previous custom path, if any. */
export async function setCustomAvatarPath(uid: string, path: string): Promise<string | null> {
  return updateAvatarFields(uid, { avatarPath: path });
}

/** Removes the custom and provider pictures; returns the previous custom path, if any. */
export async function clearAvatar(uid: string): Promise<string | null> {
  return updateAvatarFields(uid, { avatarPath: null, avatarUrl: null });
}
