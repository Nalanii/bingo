import { getStorage } from "firebase-admin/storage";
import sharp from "sharp";
import { adminApp } from "@/lib/firebase/admin";
import { ALLOWED_PHOTO_TYPES } from "@/lib/completion-photos";

/** The app's default Storage bucket — server-only. */
const bucket = getStorage(adminApp).bucket();

/** How long a signed photo URL stays valid; see `dailySignedUrlExpiry` for how it's applied. */
const SIGNED_URL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const DAY_MS = 24 * 60 * 60 * 1000;

/** Uploaded profile pictures are re-encoded to a square WebP of this many pixels a side. */
const PROFILE_PHOTO_SIZE = 512;

/** Every stored profile picture is WebP, whatever was uploaded. */
export const PROFILE_PHOTO_CONTENT_TYPE = "image/webp";

/**
 * Lets browsers reuse a downloaded photo for a day — the same window in which
 * the profile and completion signed-URL getters return the same URL for an object.
 */
const SIGNED_PHOTO_CACHE_CONTROL = "private, max-age=86400";

/**
 * Objects younger than this are left alone by `deleteProfilePhotosExcept`:
 * they may belong to an upload (e.g. in another tab) whose Firestore write
 * hasn't landed yet.
 */
const PROFILE_PHOTO_SWEEP_GRACE_MS = 10 * 60 * 1000; // 10 minutes

/** Uploaded completion photos are scaled down so their long edge is at most this many pixels. */
const COMPLETION_PHOTO_MAX_DIMENSION = 2048;

/** Every newly stored completion photo is WebP, whatever was uploaded. */
export const COMPLETION_PHOTO_CONTENT_TYPE = "image/webp";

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
 * must be an allowed type (in practice always `PROFILE_PHOTO_CONTENT_TYPE`,
 * since uploads are re-encoded). Like completion photos, each call yields a
 * new path so a replacement never serves from a stale cache; the caller
 * sweeps older objects once the new one is saved.
 */
export function profilePhotoPath(uid: string, contentType: string): string {
  const extension = ALLOWED_PHOTO_TYPES[contentType];
  return `profile-photos/${uid}/${Date.now().toString(36)}.${extension}`;
}

async function saveObject(
  path: string,
  buffer: Buffer,
  contentType: string,
  cacheControl?: string,
): Promise<void> {
  await bucket
    .file(path)
    .save(buffer, { contentType, ...(cacheControl ? { metadata: { cacheControl } } : {}) });
}

async function deleteObject(path: string): Promise<void> {
  await bucket.file(path).delete({ ignoreNotFound: true });
}

async function signObjectUrl(path: string, expires: number): Promise<string> {
  const [url] = await bucket.file(path).getSignedUrl({ action: "read", expires });
  return url;
}

/**
 * The expiry for a photo's signed URL (profile or completion): the start of the
 * current UTC day plus the usual TTL. Signing is deterministic, so every
 * request on the same day gets the same URL and browsers can cache the image,
 * while the URL still stays valid for at least six days.
 */
export function dailySignedUrlExpiry(now: number): number {
  return Math.floor(now / DAY_MS) * DAY_MS + SIGNED_URL_TTL_MS;
}

/**
 * Re-encodes an uploaded completion photo as a WebP: EXIF orientation
 * applied, scaled down (never up) to fit within a 2048x2048 box without
 * cropping, and all metadata (EXIF, GPS) dropped. Throws if the bytes aren't
 * a readable image. Animated GIFs keep their first frame.
 */
export async function normalizeCompletionPhoto(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize(COMPLETION_PHOTO_MAX_DIMENSION, COMPLETION_PHOTO_MAX_DIMENSION, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 82 })
    .toBuffer();
}

/**
 * Uploads (or overwrites) a completion photo at the given path, with a cache
 * header so browsers can reuse it while its signed URL is stable.
 */
export async function uploadCompletionPhoto(
  path: string,
  buffer: Buffer,
  contentType: string,
): Promise<void> {
  await saveObject(path, buffer, contentType, SIGNED_PHOTO_CACHE_CONTROL);
}

/** Deletes a completion photo, silently succeeding if it's already gone. */
export async function deleteCompletionPhoto(path: string): Promise<void> {
  await deleteObject(path);
}

/**
 * Deletes every object in a card's `completion-photos/{cardId}/` folder, for
 * card (and account) deletion. Sweeping the folder rather than the paths
 * completions reference also catches files a failed rollback left behind.
 * Failures are thrown so the caller stops and can retry.
 */
export async function deleteAllCompletionPhotos(cardId: string): Promise<void> {
  if (!cardId || cardId.includes("/")) {
    throw new Error("deleteAllCompletionPhotos: invalid card id");
  }
  await bucket.deleteFiles({ prefix: `completion-photos/${cardId}/` });
}

/**
 * Generates a signed URL for reading a completion photo. The URL is the same
 * for the whole UTC day (see `dailySignedUrlExpiry`) so browsers can cache it.
 */
export async function getCompletionPhotoSignedUrl(path: string): Promise<string> {
  return signObjectUrl(path, dailySignedUrlExpiry(Date.now()));
}

/**
 * Re-encodes an uploaded profile picture as a 512x512 WebP: EXIF orientation
 * applied, centre-cropped to a square, and all metadata (EXIF, GPS) dropped.
 * Throws if the bytes aren't a readable image. Animated GIFs keep their
 * first frame.
 */
export async function normalizeProfilePhoto(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize(PROFILE_PHOTO_SIZE, PROFILE_PHOTO_SIZE, { fit: "cover" })
    .webp({ quality: 82 })
    .toBuffer();
}

/**
 * Saves an already-normalized (WebP) profile picture at the given path, with
 * a cache header so browsers can reuse it while its signed URL is stable.
 */
export async function uploadProfilePhoto(path: string, webp: Buffer): Promise<void> {
  await saveObject(path, webp, PROFILE_PHOTO_CONTENT_TYPE, SIGNED_PHOTO_CACHE_CONTROL);
}

/** Deletes a profile picture, silently succeeding if it's already gone. */
export async function deleteProfilePhoto(path: string): Promise<void> {
  await deleteObject(path);
}

/**
 * Generates a signed URL for reading a profile picture. The URL is the same
 * for the whole UTC day (see `dailySignedUrlExpiry`) so browsers can cache it.
 */
export async function getProfilePhotoSignedUrl(path: string): Promise<string> {
  return signObjectUrl(path, dailySignedUrlExpiry(Date.now()));
}

/**
 * Deletes every object in a user's `profile-photos/{uid}/` folder, for account
 * deletion. Unlike `deleteProfilePhotosExcept` there is no grace window, and
 * failures are thrown so the caller stops and can retry.
 */
export async function deleteAllProfilePhotos(uid: string): Promise<void> {
  if (!uid || uid.includes("/")) {
    throw new Error("deleteAllProfilePhotos: invalid uid");
  }
  await bucket.deleteFiles({ prefix: `profile-photos/${uid}/` });
}

/**
 * Best-effort sweep of a user's `profile-photos/{uid}/` folder: deletes every
 * object except `keepPath` (pass null to keep none), skipping objects created
 * in the last few minutes in case they belong to an upload still in flight.
 * Failures are logged, never thrown — a leftover file costs a little storage,
 * not a broken page.
 */
export async function deleteProfilePhotosExcept(
  uid: string,
  keepPath: string | null,
): Promise<void> {
  if (!uid || uid.includes("/")) {
    console.error("deleteProfilePhotosExcept: refusing to sweep an invalid uid");
    return;
  }

  try {
    const [files] = await bucket.getFiles({ prefix: `profile-photos/${uid}/` });
    const cutoff = Date.now() - PROFILE_PHOTO_SWEEP_GRACE_MS;
    const stale = files.filter((file) => {
      if (file.name === keepPath) return false;
      const created = Date.parse(String(file.metadata.timeCreated ?? ""));
      return Number.isNaN(created) || created < cutoff;
    });

    const results = await Promise.allSettled(
      stale.map((file) => file.delete({ ignoreNotFound: true })),
    );
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        console.error(
          `deleteProfilePhotosExcept: failed to delete ${stale[index].name}`,
          result.reason,
        );
      }
    });
  } catch (error) {
    console.error("deleteProfilePhotosExcept: failed to list profile photos", error);
  }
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
