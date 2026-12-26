"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { Camera, ImagePlus, Trash2, X } from "lucide-react";
import type { Square } from "@/lib/firestore/cards";
import {
  logSquareCompletion,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { LOG_FORM_FIELDS } from "@/lib/completion-log";
import { MAX_NOTE_LENGTH } from "@/lib/completion-notes";
import {
  dateInputValueToCompletedAt,
  isValidDateInputValue,
  todayDateInputValue,
} from "@/lib/date-input";
import { photoTypeError, preparePhotoForUpload } from "@/lib/prepare-photo";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useExitAnimation } from "@/lib/use-exit-animation";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DATE_CHIP_CLASS, DATE_CLEAR_BUTTON_CLASS } from "@/components/ui/date-chip";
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
 * Modal dialog that logs one completion for a square — an optional date
 * (left empty, it logs as undated), an optional photo and an optional note —
 * in a single save. Shares the completion history modal's chrome and photo
 * handling, including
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
  // Starts empty: an empty date logs the completion as undated.
  const [dateValue, setDateValue] = useState("");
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
  const dateInputRef = useRef<HTMLInputElement>(null);
  // Lets a photo that finishes preparing after the dialog is gone skip
  // creating an object URL nothing would ever revoke.
  const mountedRef = useRef(false);
  const dateId = useId();
  const noteId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
  // A photo still being shrunk counts: the user has already picked it.
  const isDirty = photo !== null || preparingPhoto || note.trim() !== "";
  // Counter stays hidden until the note is most of the way to the limit.
  const showCounter = note.length >= MAX_NOTE_LENGTH * 0.8;
  const busy = pending || state === "closing";
  // It only closes with input in it once that is saved or the discard is confirmed.
  useUnsavedChanges(isDirty && state !== "closing");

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
    // A native date input reports "" while partly typed; don't log that as undated.
    const halfTyped = dateValue === "" && dateInputRef.current?.validity.badInput === true;
    if (halfTyped || (dateValue !== "" && !isValidDateInputValue(dateValue))) {
      setDateError("Enter a valid date.");
      return;
    }

    setPending(true);
    setDateError(null);
    setSaveError(null);

    try {
      const formData = new FormData();
      // An absent completedAt field is what marks the entry as undated.
      if (dateValue !== "") {
        formData.append(LOG_FORM_FIELDS.completedAt, dateInputValueToCompletedAt(dateValue));
      }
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

    const typeError = photoTypeError(file);
    if (typeError) {
      setPhotoError(typeError);
      return;
    }
    setPhotoError(null);
    setPreparingPhoto(true);

    try {
      const prepared = await preparePhotoForUpload(file);
      if (!mountedRef.current) return;
      if (!prepared.ok) {
        setPhotoError(prepared.error);
        return;
      }

      setPhoto({ file: prepared.file, url: URL.createObjectURL(prepared.file) });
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
          : "[animation:fade-out_150ms_ease-in_forwards]",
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
          "border-control-border bg-card text-card-foreground mx-4 flex max-h-[85vh] w-full max-w-md flex-col gap-5 overflow-x-hidden rounded-[var(--radius-md)] border-2 p-5 shadow-[0_6px_0_0_rgba(0,0,0,0.25)] focus-visible:outline-none sm:p-6",
          state === "open"
            ? "[animation:pop-in_150ms_ease-out]"
            : "[animation:pop-out_150ms_ease-in_forwards]",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="font-display text-2xl leading-none font-bold">Log it!</h2>
            {/* The square being logged, as a magenta tag beside the title. */}
            <p className="bg-primary/15 text-primary-on-surface max-w-full rounded-full px-3 py-1 text-sm font-semibold break-words">
              {square.label}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="border-control-border bg-card text-card-foreground hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            onClick={attemptClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* -m-1 p-1: room inside the scroll area for focus rings, which overflow clipping would otherwise cut off. */}
        <div className="-m-1 flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-1">
          {/* Date and photo share a row, wrapping the photo below on narrow screens. */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={dateId} className="text-sm font-semibold select-none">
                  Date <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={dateInputRef}
                    id={dateId}
                    type="date"
                    max={today}
                    className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background w-auto max-w-full min-w-0 appearance-none rounded-[var(--radius-sm)] border-2 px-2 py-1.5 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                    value={dateValue}
                    onChange={(event) => {
                      setDateValue(event.target.value);
                      setDateError(null);
                    }}
                    disabled={pending}
                  />
                  {dateValue === "" ? (
                    <button
                      type="button"
                      className={cn(DATE_CHIP_CLASS, "px-3 py-1.5 text-sm")}
                      disabled={pending}
                      onClick={() => {
                        setDateValue(today);
                        setDateError(null);
                      }}
                    >
                      Today
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Clear date"
                      className={cn(DATE_CHIP_CLASS, DATE_CLEAR_BUTTON_CLASS, "h-8 w-8")}
                      disabled={pending}
                      onClick={() => {
                        setDateValue("");
                        setDateError(null);
                      }}
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {photo && (
                  // eslint-disable-next-line @next/next/no-img-element -- local object URL preview, nothing for next/image to optimize.
                  <img
                    src={photo.url}
                    alt="Selected photo"
                    className="border-control-border h-9 w-9 shrink-0 rounded-[var(--radius-sm)] border-2 object-cover"
                  />
                )}
                {/* `after:` stretches the 36px button's tap target to 44px tall. */}
                <button
                  type="button"
                  className="border-control-border text-muted-foreground hover:border-secondary hover:text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background relative flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border-2 border-dashed px-3 text-sm font-semibold transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={preparingPhoto || pending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {preparingPhoto ? (
                    <Spinner className="h-4 w-4" />
                  ) : photo ? (
                    <ImagePlus className="h-4 w-4" />
                  ) : (
                    <Camera className="h-4 w-4" />
                  )}
                  {photo ? "Replace photo" : "Add photo"}
                </button>
                {photo && (
                  <button
                    type="button"
                    className="text-destructive focus-visible:ring-ring focus-visible:ring-offset-background relative flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 text-sm font-medium after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={preparingPhoto || pending}
                    onClick={handleRemovePhoto}
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove
                  </button>
                )}
              </div>
            </div>
            {dateError && (
              <p role="alert" className="text-destructive text-xs">
                {dateError}
              </p>
            )}
            {photoError && (
              <p role="alert" className="text-destructive text-xs">
                {photoError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={noteId} className="text-sm font-semibold select-none">
              Note
            </label>
            <textarea
              ref={noteRef}
              id={noteId}
              className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background min-h-32 w-full resize-none overflow-hidden rounded-[var(--radius-sm)] border-2 px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              placeholder="How did it go?"
              maxLength={MAX_NOTE_LENGTH}
              rows={5}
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
            className="w-full sm:w-auto"
            loading={pending}
            disabled={busy || preparingPhoto}
            onClick={handleAdd}
          >
            {pending ? "Adding…" : "Add Completion"}
          </Button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          tabIndex={-1}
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
          onCancel={() => setShowDiscardConfirm(false)}
          onConfirm={() => requestClose(onClose)}
        />
      )}
    </div>
  );
}
