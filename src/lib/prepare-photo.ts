import {
  ALLOWED_PHOTO_TYPES_LABEL,
  MAX_PHOTO_SIZE_BYTES,
  isAllowedPhotoType,
} from "@/lib/completion-photos";
import { compressPhotoToFit } from "@/lib/compress-photo";

/**
 * Browser-side preparation of a picked completion photo, shared by the log
 * dialog and the completion history modal. Kept apart from
 * `completion-photos.ts`, which the server imports too, because compression
 * needs browser-only canvas APIs.
 */

export type PreparePhotoResult = { ok: true; file: File } | { ok: false; error: string };

/**
 * The error to show for a file of an unsupported type, or `null` if it's
 * allowed. Exported separately so callers can reject a bad file before
 * showing a spinner for `preparePhotoForUpload`.
 */
export function photoTypeError(file: File): string | null {
  return isAllowedPhotoType(file.type)
    ? null
    : `Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.`;
}

/**
 * Checks a picked photo's type and size, shrinking it in the browser when
 * it's over `MAX_PHOTO_SIZE_BYTES`. Resolves the file to upload (the original
 * when it already fits) or the error to show; never rejects.
 */
export async function preparePhotoForUpload(file: File): Promise<PreparePhotoResult> {
  const typeError = photoTypeError(file);
  if (typeError) return { ok: false, error: typeError };
  if (file.size <= MAX_PHOTO_SIZE_BYTES) return { ok: true, file };

  // Full-resolution phone photos are routinely over the limit, so try
  // shrinking them in the browser first. This can't wait for the server:
  // its request body limit rejects an oversized upload before the action
  // runs.
  let compressed: File | null;
  try {
    compressed = await compressPhotoToFit(file, MAX_PHOTO_SIZE_BYTES);
  } catch (error) {
    console.error("preparePhotoForUpload: failed to compress photo", error);
    compressed = null;
  }
  if (compressed) return { ok: true, file: compressed };

  const maxMb = MAX_PHOTO_SIZE_BYTES / (1024 * 1024);
  return {
    ok: false,
    error:
      file.type === "image/gif"
        ? `GIF is too large (max ${maxMb}MB). GIFs can't be shrunk automatically.`
        : `Photo is too large (max ${maxMb}MB) and couldn't be shrunk enough to fit.`,
  };
}
