"use server";

import { revalidatePath } from "next/cache";
import { getUserCheckingRevocation } from "@/lib/auth";
import {
  ALLOWED_PHOTO_TYPES_LABEL,
  MAX_PHOTO_SIZE_BYTES,
  isAllowedPhotoType,
} from "@/lib/completion-photos";
import { clearAvatar, setCustomAvatarPath, setDisplayName } from "@/lib/firestore/profiles";
import {
  PROFILE_PHOTO_CONTENT_TYPE,
  deleteProfilePhoto,
  deleteProfilePhotosExcept,
  getProfilePhotoSignedUrl,
  normalizeProfilePhoto,
  profilePhotoPath,
  uploadProfilePhoto as saveProfilePhotoFile,
} from "@/lib/firebase/storage";
import { normalizeDisplayName } from "@/lib/profile";

export type UpdateDisplayNameResult =
  { ok: true; displayName: string | null } | { ok: false; error: string };

export type UploadProfilePhotoResult =
  { ok: true; avatarUrl: string } | { ok: false; error: string };

export type RemoveProfilePhotoResult = { ok: true } | { ok: false; error: string };

const SIGN_IN_ERROR = "You need to sign in to do that.";
const GENERIC_ERROR = "Something went wrong. Try again.";
const UNREADABLE_PHOTO_ERROR = "We couldn't read that photo. Try a different one.";

/** Deletes an orphaned or replaced picture; a failure is logged, never surfaced. */
async function deletePhotoQuietly(path: string, context: string): Promise<void> {
  try {
    await deleteProfilePhoto(path);
  } catch (error) {
    console.error(`${context}: failed to delete profile photo`, error);
  }
}

/** Saves the current user's display name; a blank name clears it. */
export async function updateDisplayName(raw: string): Promise<UpdateDisplayNameResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGN_IN_ERROR };
  }

  const normalized = normalizeDisplayName(raw);
  if (!normalized.ok) {
    return normalized;
  }

  try {
    await setDisplayName(user.uid, normalized.value);
    revalidatePath("/", "layout");
    return { ok: true, displayName: normalized.value };
  } catch (error) {
    console.error("updateDisplayName: failed to save display name", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Uploads (or replaces) the current user's profile picture. */
export async function uploadProfilePhoto(formData: FormData): Promise<UploadProfilePhotoResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGN_IN_ERROR };
  }

  const file = formData.get("photo");
  if (!(file instanceof File)) {
    return { ok: false, error: "No photo was provided." };
  }
  if (!isAllowedPhotoType(file.type)) {
    return { ok: false, error: `Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.` };
  }
  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    return {
      ok: false,
      error: `Photo is too large (max ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)}MB).`,
    };
  }

  let webp: Buffer;
  try {
    // Re-encoding strips EXIF/GPS metadata and caps the stored size.
    webp = await normalizeProfilePhoto(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    console.error("uploadProfilePhoto: failed to read photo", error);
    return { ok: false, error: UNREADABLE_PHOTO_ERROR };
  }

  try {
    const path = profilePhotoPath(user.uid, PROFILE_PHOTO_CONTENT_TYPE);
    await saveProfilePhotoFile(path, webp);

    let previousPath: string | null;
    try {
      previousPath = await setCustomAvatarPath(user.uid, path);
    } catch (error) {
      await deletePhotoQuietly(path, "uploadProfilePhoto");
      throw error;
    }

    await Promise.all([
      previousPath && previousPath !== path
        ? deletePhotoQuietly(previousPath, "uploadProfilePhoto")
        : undefined,
      deleteProfilePhotosExcept(user.uid, path),
    ]);

    const avatarUrl = await getProfilePhotoSignedUrl(path);
    revalidatePath("/", "layout");
    return { ok: true, avatarUrl };
  } catch (error) {
    console.error("uploadProfilePhoto: failed to upload photo", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Removes the current user's profile picture (custom and provider), falling back to the initial avatar. */
export async function removeProfilePhoto(): Promise<RemoveProfilePhotoResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGN_IN_ERROR };
  }

  try {
    const previousPath = await clearAvatar(user.uid);
    await Promise.all([
      previousPath ? deletePhotoQuietly(previousPath, "removeProfilePhoto") : undefined,
      deleteProfilePhotosExcept(user.uid, null),
    ]);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error("removeProfilePhoto: failed to remove photo", error);
    return { ok: false, error: GENERIC_ERROR };
  }
}
