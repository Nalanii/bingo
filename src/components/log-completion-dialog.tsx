"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import type { Square } from "@/lib/firestore/cards";
import {
  logSquareCompletion,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { LOG_FORM_FIELDS } from "@/lib/completion-log";
import { MAX_NOTE_LENGTH } from "@/lib/completion-notes";
import {
  ALLOWED_PHOTO_TYPES_LABEL,
  MAX_PHOTO_SIZE_BYTES,
  isAllowedPhotoType,
} from "@/lib/completion-photos";
import { compressPhotoToFit } from "@/lib/compress-photo";
import {
  dateInputValueToCompletedAt,
  isValidDateInputValue,
  todayDateInputValue,
} from "@/lib/date-input";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useExitAnimation } from "@/lib/use-exit-animation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface LogCompletionDialogProps {
  cardId: string;
  square: Square;
  onClose: () => void;
  /** Called with the new entry once it's saved, just before the dialog starts closing. */
  onLogged: (entry: CompletionHistoryEntry) => void;
}

/** A picked photo plus the object URL its thumbnail renders from. */
interface SelectedPhoto {
  file: File;
  url: string;
}

/**
 * Modal dialog that logs one completion for a square — date (defaulting to
 * today), an optional photo and an optional note — in a single save. Shares
 * the completion history modal's chrome and photo handling, including
 * shrinking oversized photos in the browser as soon as they're picked, so the
 * thumbnail shows exactly the file that will be uploaded.
 */
export function LogCompletionDialog({
  cardId,
  square,
  onClose,
  onLogged,
}: LogCompletionDialogProps) {
  const [today] = useState(() => todayDateInputValue());
  const [dateValue, setDateValue] = useState(today);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const { state, requestClose } = useExitAnimation();

  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const dateId = useId();
  const noteId = useId();

  // Each object URL is revoked once its photo is replaced or removed, or the
  // dialog unmounts. `photo` only ever changes after mount, so Strict Mode's
  // mount-time double effect can't revoke a URL that's still on screen.
  useEffect(() => {
    if (!photo) return;
    const { url } = photo;
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  // The note textarea starts at one row and grows to fit its content.
  useLayoutEffect(() => {
    const textarea = noteRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [note]);

  // A changed date alone isn't worth a confirmation — it's one tap to redo.
  const isDirty = photo !== null || note.trim() !== "";
  // Counter stays hidden until the note is most of the way to the limit.
  const showCounter = note.length >= MAX_NOTE_LENGTH * 0.8;
  const busy = pending || state === "closing";

  /** Closes the dialog directly if nothing was entered, otherwise asks for confirmation first. */
  function attemptClose() {
    // Closing mid-save would hide whether the entry was logged.
    if (busy) return;
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    requestClose(onClose);
  }

  useDialogA11y(dialogRef, attemptClose);

  async function handleAdd() {
    if (busy || preparingPhoto) return;
    if (!isValidDateInputValue(dateValue)) {
      setDateError("Enter a valid date.");
      return;
    }

    setPending(true);
    setDateError(null);
    setSaveError(null);

    try {
      const formData = new FormData();
      formData.append(LOG_FORM_FIELDS.completedAt, dateInputValueToCompletedAt(dateValue));
      formData.append(LOG_FORM_FIELDS.note, note);
      if (photo) formData.append(LOG_FORM_FIELDS.photo, photo.file);

      const result = await logSquareCompletion(cardId, square.id, formData);
      if (!result.ok) {
        setSaveError(result.error);
        return;
      }

      onLogged(result.entry);
      requestClose(onClose);
    } catch (error) {
      console.error("handleAdd: failed to log completion", error);
      setSaveError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function handlePhotoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!isAllowedPhotoType(file.type)) {
      setPhotoError(`Photo must be a ${ALLOWED_PHOTO_TYPES_LABEL} image.`);
      return;
    }
    setPhotoError(null);
    setPreparingPhoto(true);

    try {
      let picked: File | null = file;
      if (file.size > MAX_PHOTO_SIZE_BYTES) {
        // Full-resolution phone photos are routinely over the limit, so try
        // shrinking them in the browser first — the server's request body
        // limit would reject an oversized upload before the action runs.
        try {
          picked = await compressPhotoToFit(file, MAX_PHOTO_SIZE_BYTES);
        } catch (error) {
          console.error("handlePhotoFileChange: failed to compress photo", error);
          picked = null;
        }
      }
      if (!picked) {
        const maxMb = MAX_PHOTO_SIZE_BYTES / (1024 * 1024);
        setPhotoError(
          file.type === "image/gif"
            ? `GIF is too large (max ${maxMb}MB). GIFs can't be shrunk automatically.`
            : `Photo is too large (max ${maxMb}MB) and couldn't be shrunk enough to fit.`,
        );
        return;
      }

      setPhoto({ file: picked, url: URL.createObjectURL(picked) });
    } finally {
      setPreparingPhoto(false);
    }
  }

  function handleRemovePhoto() {
    setPhoto(null);
    setPhotoError(null);
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center bg-black/50",
        state === "open"
          ? "[animation:fade-in_150ms_ease-out]"
          : "[animation:fade-out_150ms_ease-in]",
      )}
      onClick={attemptClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Log completion for ${square.label}`}
        tabIndex={-1}
        data-state={state}
        className={cn(
          // overflow-x-hidden: see completion-history-modal.tsx — this
          // dialog is `fixed`, so it needs its own clip to stop a wide
          // native date input from forcing horizontal scroll on the page.
          "border-border bg-card text-card-foreground mx-4 flex max-h-[80vh] w-full max-w-md flex-col gap-3 overflow-x-hidden rounded-[var(--radius-sm)] border-2 p-4 focus-visible:outline-none sm:max-w-lg",
          state === "open"
            ? "[animation:pop-in_150ms_ease-out]"
            : "[animation:pop-out_150ms_ease-in]",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="flex flex-col text-sm font-bold sm:text-base">
            Log it!
            <span className="text-muted-foreground text-xs font-normal">{square.label}</span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            className="border-control-border bg-card text-card-foreground hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs leading-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            onClick={attemptClose}
          >
            ✕
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto">
          <div className="flex flex-col gap-1">
            <label htmlFor={dateId} className="text-xs font-semibold">
              Date
            </label>
            <input
              id={dateId}
              type="date"
              max={today}
              className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background w-full max-w-[9rem] appearance-none rounded-[var(--radius-sm)] border px-2 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:w-fit"
              value={dateValue}
              onChange={(event) => {
                setDateValue(event.target.value);
                setDateError(null);
              }}
              disabled={pending}
            />
            {dateError && (
              <p role="alert" className="text-destructive text-xs">
                {dateError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {photo && (
                // eslint-disable-next-line @next/next/no-img-element -- local object URL preview, nothing for next/image to optimize.
                <img
                  src={photo.url}
                  alt="Selected photo"
                  className="border-control-border h-12 w-12 rounded-[var(--radius-sm)] border object-cover"
                />
              )}
              <button
                type="button"
                className="border-control-border bg-card text-card-foreground hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-1 text-xs font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                disabled={preparingPhoto || pending}
                onClick={() => fileInputRef.current?.click()}
              >
                {preparingPhoto ? (
                  <Spinner className="h-3 w-3" />
                ) : photo ? (
                  <ImagePlus className="h-3 w-3" />
                ) : (
                  <Camera className="h-3 w-3" />
                )}
                {photo ? "Replace photo" : "Add photo"}
              </button>
              {photo && (
                <button
                  type="button"
                  className="text-destructive focus-visible:ring-ring focus-visible:ring-offset-background flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={preparingPhoto || pending}
                  onClick={handleRemovePhoto}
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              )}
            </div>
            {photoError && (
              <p role="alert" className="text-destructive text-xs">
                {photoError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="text-xs font-semibold">
              Note
            </label>
            <textarea
              ref={noteRef}
              id={noteId}
              className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background w-full resize-none overflow-hidden rounded-[var(--radius-sm)] border px-2 py-1 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              placeholder="Add a note…"
              maxLength={MAX_NOTE_LENGTH}
              rows={1}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={pending}
            />
            {showCounter && (
              <span className="text-muted-foreground self-end text-xs">
                {note.length}/{MAX_NOTE_LENGTH}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          {saveError && (
            <p role="alert" className="text-destructive text-xs">
              {saveError}
            </p>
          )}
          <Button
            type="button"
            size="sm"
            loading={pending}
            disabled={busy || preparingPhoto}
            onClick={handleAdd}
          >
            {pending ? "Adding…" : "Add"}
          </Button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={handlePhotoFileChange}
        />
      </div>

      {showDiscardConfirm && (
        <ConfirmDialog
          ariaLabel="Discard this entry?"
          message="Discard this entry?"
          cancelLabel="Keep editing"
          confirmLabel="Discard"
          zIndexClassName="z-[60]"
          manageFocus={false}
          onCancel={() => setShowDiscardConfirm(false)}
          onConfirm={() => requestClose(onClose)}
        />
      )}
    </div>
  );
}
