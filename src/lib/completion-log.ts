import { MAX_NOTE_LENGTH } from "@/lib/completion-notes";
import {
  ALLOWED_PHOTO_TYPES_LABEL,
  MAX_PHOTO_SIZE_BYTES,
  isAllowedPhotoType,
} from "@/lib/completion-photos";

/** Field names the log-completion form posts, shared by the form and its server action. */
export const LOG_FORM_FIELDS = {
  completedAt: "completedAt",
  note: "note",
  photo: "photo",
} as const;

export type LogCompletionInput = {
  completedAt: Date;
  note: string | null;
  photo: File | null;
};

export type ParseLogCompletionResult =
  | { ok: true; value: LogCompletionInput }
  | { ok: false; error: string };

/**
 * Validates the log-completion form: `completedAt` must be a valid ISO
 * timestamp no later than `now`; the note is trimmed (empty becomes `null`)
 * and capped at `MAX_NOTE_LENGTH`; an empty file counts as no photo, and any
 * other photo must pass the same type and size rules as photo uploads.
 */
export function parseLogCompletionForm(
  formData: FormData,
  now: Date,
): ParseLogCompletionResult {
  const rawCompletedAt = formData.get(LOG_FORM_FIELDS.completedAt);
  const completedAt =
    typeof rawCompletedAt === "string" && rawCompletedAt !== ""
      ? new Date(rawCompletedAt)
      : null;
  if (!completedAt || Number.isNaN(completedAt.getTime())) {
    return { ok: false, error: "Enter a valid date." };
  }
  if (completedAt.getTime() > now.getTime()) {
    return { ok: false, error: "Completion date can't be in the future." };
  }

  const rawNote = formData.get(LOG_FORM_FIELDS.note);
  const trimmedNote = typeof rawNote === "string" ? rawNote.trim() : "";
  if (trimmedNote.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: `Note is too long (max ${MAX_NOTE_LENGTH} characters).` };
  }

  const rawPhoto = formData.get(LOG_FORM_FIELDS.photo);
  const photo = rawPhoto instanceof File && rawPhoto.size > 0 ? rawPhoto : null;
  if (photo) {
    if (!isAllowedPhotoType(photo.type)) {
      return { ok: false, error: `Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.` };
    }
    if (photo.size > MAX_PHOTO_SIZE_BYTES) {
      return {
        ok: false,
        error: `Photo is too large (max ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)}MB).`,
      };
    }
  }

  return { ok: true, value: { completedAt, note: trimmedNote || null, photo } };
}
