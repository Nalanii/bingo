import { getStorage } from "firebase-admin/storage";
import sharp from "sharp";
import { adminApp } from "@/lib/firebase/admin";
import { ALLOWED_PHOTO_TYPES } from "@/lib/completion-photos";

/** The app's default Storage bucket — server-only. */
const bucket = getStorage(adminApp).bucket();

/** Signed URLs are regenerated on every completion-history fetch, so a short window is fine. */
const SIGNED_URL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Builds the Storage object path for a completion's photo. `contentType` must
 * be an allowed type. Each call yields a new path (a timestamp suffix) so a
 * replacement photo never overwrites the previous object — the path feeds the
 * export image's version hash, so a stable path would leave stale cached
 * exports. The caller deletes the previous object once the new one is saved.
 */
export function completionPhotoPath(
  cardId: string,
  completionId: string,
  contentType: string,
): string {
  const extension = ALLOWED_PHOTO_TYPES[contentType];
  return `completion-photos/${cardId}/${completionId}-${Date.now().toString(36)}.${extension}`;
}

/**
 * Builds the Storage object path for a user's profile picture. `contentType`
 * must be an allowed type. Like completion photos, each call yields a new path
 * so a replacement never serves from a stale cache; the caller deletes the
 * previous object once the new one is saved.
 */
export function profilePhotoPath(uid: string, contentType: string): string {
  const extension = ALLOWED_PHOTO_TYPES[contentType];
  return `profile-photos/${uid}/${Date.now().toString(36)}.${extension}`;
}

async function saveObject(path: string, buffer: Buffer, contentType: string): Promise<void> {
  await bucket.file(path).save(buffer, { contentType });
}

async function deleteObject(path: string): Promise<void> {
  await bucket.file(path).delete({ ignoreNotFound: true });
}

async function signObjectUrl(path: string): Promise<string> {
  const [url] = await bucket.file(path).getSignedUrl({
    action: "read",
    expires: Date.now() + SIGNED_URL_TTL_MS,
  });
  return url;
}

/** Uploads (or overwrites) a completion photo at the given path. */
export async function uploadCompletionPhoto(
  path: string,
  buffer: Buffer,
  contentType: string,
): Promise<void> {
  await saveObject(path, buffer, contentType);
}

/** Deletes a completion photo, silently succeeding if it's already gone. */
export async function deleteCompletionPhoto(path: string): Promise<void> {
  await deleteObject(path);
}

/** Generates a time-limited signed URL for reading a completion photo. */
export async function getCompletionPhotoSignedUrl(path: string): Promise<string> {
  return signObjectUrl(path);
}

/** Uploads (or overwrites) a profile picture at the given path. */
export async function uploadProfilePhoto(
  path: string,
  buffer: Buffer,
  contentType: string,
): Promise<void> {
  await saveObject(path, buffer, contentType);
}

/** Deletes a profile picture, silently succeeding if it's already gone. */
export async function deleteProfilePhoto(path: string): Promise<void> {
  await deleteObject(path);
}

/** Generates a time-limited signed URL for reading a profile picture. */
export async function getProfilePhotoSignedUrl(path: string): Promise<string> {
  return signObjectUrl(path);
}

/**
 * Downloads a completion photo and re-encodes it as a JPEG data URI (EXIF
 * orientation applied, quality 82 to keep the payload small), scaled
 * down to fit within a `size`x`size` box without cropping (the caller
 * renders it with `object-fit: contain` in a box of that size, so the full
 * photo shows letterboxed rather than square-cropped). Used by the export
 * image (see GitHub issue #64) instead of a signed URL: satori's rasterizer
 * (resvg, bundled with `next/og`) silently drops WebP `<img>` sources rather
 * than erroring — confirmed live, a WebP completion photo produced a valid
 * PNG export with that one thumbnail just missing, no error logged anywhere.
 * Normalizing every format to JPEG here removes that dependency entirely, and
 * avoids satori needing to fetch the image itself over the network at render
 * time. Not used by the completion-history modal, which renders photos as
 * normal browser `<img>` tags — any format the browser itself supports is
 * fine there.
 */
export async function getCompletionPhotoDataUri(path: string, size: number): Promise<string> {
  const [buffer] = await bucket.file(path).download();
  const jpeg = await sharp(buffer)
    .rotate()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    // JPEG has no alpha; blend transparency into the export's dark background
    // (BACKGROUND token) rather than letting it turn pure black.
    .flatten({ background: "#171325" })
    .jpeg({ quality: 82 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}
