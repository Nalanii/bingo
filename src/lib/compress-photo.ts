import { ALLOWED_PHOTO_TYPES, isAllowedPhotoType } from "@/lib/completion-photos";

/**
 * Client-side shrinking for completion photos that are over the upload size
 * limit. Has to run in the browser: the server action's request body limit
 * (`serverActions.bodySizeLimit` in next.config.ts) rejects an oversized
 * request before the action itself ever runs.
 */

/** Longest edge, in pixels, a compressed photo is scaled down to before its first encode. */
export const MAX_COMPRESSED_EDGE_PX = 2560;

/** Lossy-encoder quality settings tried in order at each size. */
export const QUALITY_STEPS = [0.85, 0.7, 0.55] as const;

/** Size multipliers (of the capped size) tried in order once every quality step has failed. */
export const SCALE_STEPS = [1, 0.75, 0.5, 0.35] as const;

/** A decoded image ready to be drawn, plus a way to release its memory. */
export interface DecodedPhoto {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

/** Decodes and re-encodes images. Swappable so the decision logic can be unit tested without a real canvas. */
export interface PhotoCodec {
  decode(file: File): Promise<DecodedPhoto>;
  /** Encodes `photo` drawn at `width`×`height`. The blob's type may differ from `type` if the browser can't encode it (Safari falls back to PNG for WebP). */
  encode(
    photo: DecodedPhoto,
    width: number,
    height: number,
    type: string,
    quality: number,
  ): Promise<Blob | null>;
}

/** Whether a photo needs (and can safely get) client-side shrinking before upload. */
export function shouldCompressPhoto(file: File, maxBytes: number): boolean {
  if (file.size <= maxBytes) return false;
  // Redrawing a GIF on a canvas keeps only its first frame, so an animated
  // GIF would silently stop animating. Oversized GIFs stay "too large".
  if (file.type === "image/gif") return false;
  return isAllowedPhotoType(file.type);
}

/**
 * JPEG is smallest for camera photos, but it has no alpha channel. PNG and
 * WebP sources might be transparent, so they're re-encoded as WebP, which
 * keeps the alpha channel and is already an allowed upload type.
 */
export function compressedPhotoType(sourceType: string): "image/jpeg" | "image/webp" {
  return sourceType === "image/png" || sourceType === "image/webp" ? "image/webp" : "image/jpeg";
}

/** Scales `width`×`height` so neither edge exceeds `maxEdge`, keeping the aspect ratio. Never upscales. */
export function fitWithinEdge(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Swaps a file name's extension for the one matching `type` ("IMG_1234.png" → "IMG_1234.webp"). */
function renameForType(name: string, type: string): string {
  const extension = ALLOWED_PHOTO_TYPES[type];
  const base = name.replace(/\.[^./\\]+$/, "") || "photo";
  return `${base}.${extension}`;
}

/**
 * Shrinks `file` until it fits within `maxBytes`.
 *
 * - Files already within the limit are returned as-is, without re-encoding.
 * - GIFs and unsupported types over the limit return `null` (see `shouldCompressPhoto`).
 * - Otherwise the image is decoded with its EXIF orientation applied, capped
 *   to `MAX_COMPRESSED_EDGE_PX`, and re-encoded at decreasing quality, then
 *   decreasing size, until it fits. Returns `null` if no attempt fits.
 *
 * Re-encoding also drops the original's EXIF metadata, such as GPS location.
 * Decode failures (e.g. a corrupt file) are thrown for the caller to handle.
 */
export async function compressPhotoToFit(
  file: File,
  maxBytes: number,
  codec: PhotoCodec = browserPhotoCodec,
): Promise<File | null> {
  if (file.size <= maxBytes) return file;
  if (!shouldCompressPhoto(file, maxBytes)) return null;

  const targetType = compressedPhotoType(file.type);
  const photo = await codec.decode(file);
  try {
    const capped = fitWithinEdge(photo.width, photo.height, MAX_COMPRESSED_EDGE_PX);

    for (const scale of SCALE_STEPS) {
      const width = Math.max(1, Math.round(capped.width * scale));
      const height = Math.max(1, Math.round(capped.height * scale));

      for (const quality of QUALITY_STEPS) {
        const blob = await codec.encode(photo, width, height, targetType, quality);
        if (!blob) break;

        const outputType = blob.type || targetType;
        // A browser that can't encode the requested type hands back some
        // other format instead; only keep it if the server will accept it.
        if (!isAllowedPhotoType(outputType) || outputType === "image/gif") return null;

        if (blob.size <= maxBytes) {
          return new File([blob], renameForType(file.name, outputType), {
            type: outputType,
            lastModified: file.lastModified,
          });
        }
        // A lossless fallback (PNG) ignores quality, so only a smaller size can help.
        if (outputType === "image/png") break;
      }
    }
    return null;
  } finally {
    photo.release();
  }
}

/** Decodes with EXIF orientation applied, falling back to an <img> where `createImageBitmap` (or its options) isn't supported. */
async function decodeInBrowser(file: File): Promise<DecodedPhoto> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Fall through to the <img> path below.
    }
  }

  // Browsers apply EXIF orientation to <img> by default (`image-orientation: from-image`).
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    release: () => URL.revokeObjectURL(url),
  };
}

function encodeInBrowser(
  photo: DecodedPhoto,
  width: number,
  height: number,
  type: string,
  quality: number,
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);

  if (type === "image/jpeg") {
    // JPEG has no alpha; without a fill, any transparent pixels turn black.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(photo.source, 0, 0, width, height);

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        // Free the backing store now rather than waiting for GC; iOS Safari
        // caps total canvas memory and large photos get there quickly.
        canvas.width = 0;
        canvas.height = 0;
        resolve(blob);
      },
      type,
      quality,
    );
  });
}

export const browserPhotoCodec: PhotoCodec = {
  decode: decodeInBrowser,
  encode: encodeInBrowser,
};
