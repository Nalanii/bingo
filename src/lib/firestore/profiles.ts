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
  hasCustomAvatar: boolean;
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

/** Creates or updates the `profiles/{uid}` doc from decoded auth claims. */
export async function upsertProfile(profile: Profile): Promise<void> {
  const ref = profileRef(profile.uid);
  const snapshot = await ref.get();

  await ref.set(signInProfileUpdate(snapshot.exists ? snapshot.data() : undefined, profile, new Date()), {
    merge: true,
  });
}

/** The picture to show for a profile doc: custom upload, else provider URL, else null. */
export async function resolveAvatarUrl(data: DocumentData | undefined): Promise<string | null> {
  if (typeof data?.avatarPath === "string") return getProfilePhotoSignedUrl(data.avatarPath);
  return typeof data?.avatarUrl === "string" ? data.avatarUrl : null;
}

/** Reads the user's own profile; a missing doc yields an all-empty profile. */
export async function getOwnProfile(uid: string): Promise<OwnProfile> {
  const data = (await profileRef(uid).get()).data();
  return {
    uid,
    email: typeof data?.email === "string" ? data.email : null,
    displayName: typeof data?.displayName === "string" ? data.displayName : null,
    avatarUrl: await resolveAvatarUrl(data),
    hasCustomAvatar: typeof data?.avatarPath === "string",
  };
}

/** Saves the user's chosen name (null clears it) and stops sign-in from overwriting it. */
export async function setDisplayName(uid: string, displayName: string | null): Promise<void> {
  await profileRef(uid).set({ displayName, nameEdited: true, updatedAt: new Date() }, { merge: true });
}

/**
 * Applies `fields` to the profile in a transaction and returns the previous
 * `avatarPath` (or null) so the caller can delete the replaced file.
 */
async function updateAvatarFields(uid: string, fields: Record<string, unknown>): Promise<string | null> {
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
