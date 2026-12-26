"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { Camera, Check, ImagePlus, Trash2, Undo2, X } from "lucide-react";
import type { Square } from "@/lib/firestore/cards";
import {
  getSquareCompletionHistory,
  removeSquareCompletionPhoto,
  updateSquareCompletionDate,
  updateSquareCompletionNote,
  uploadSquareCompletionPhoto,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { MAX_NOTE_LENGTH } from "@/lib/completion-notes";
import {
  compareCompletionsNewestFirst,
  compareCompletionsOldestFirst,
} from "@/lib/completion-order";
import {
  dateInputValueToIso,
  isoToDateInputValue,
  isValidDateInputValue,
  todayDateInputValue,
} from "@/lib/date-input";
import { NO_DATE_LABEL, formatCompletionDate } from "@/lib/format-completion-date";
import { photoTypeError, preparePhotoForUpload } from "@/lib/prepare-photo";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useExitAnimation } from "@/lib/use-exit-animation";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { DATE_CHIP_CLASS, DATE_CLEAR_BUTTON_CLASS } from "@/components/ui/date-chip";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/** How long after the last keystroke a note edit is saved automatically. */
export const NOTE_AUTOSAVE_DELAY_MS = 800;

const GENERIC_ERROR = "Something went wrong. Try again.";

interface CompletionHistoryModalProps {
  cardId: string;
  square: Square;
  onClose: () => void;
  /** Called whenever this square's completion entries are freshly fetched (initial load and after a date change), so callers can keep their own "latest completion" state in sync. */
  onEntriesChange?: (entries: CompletionHistoryEntry[]) => void;
  /** When given, shows an "Undo completion" button that confirms first, then calls this. The caller closes the modal and performs the undo. */
  onUndo?: () => void;
}

/** The date-input value for an entry; `""` when it has no date. */
function entryDateInputValue(entry: CompletionHistoryEntry): string {
  return entry.completedAt === null ? "" : isoToDateInputValue(entry.completedAt);
}

/** Returns `record` without `key`, for clearing a per-entry error. */
function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([id]) => id !== key));
}

/**
 * Modal dialog listing a square's completion history. Every edit saves on
 * its own: a date as soon as a valid one is picked, a note after a short
 * pause in typing (or on blur), and a photo on pick, or on remove once confirmed.
 * Owns its own fetch/loading/error/save state.
 */
export function CompletionHistoryModal({
  cardId,
  square,
  onClose,
  onEntriesChange,
  onUndo,
}: CompletionHistoryModalProps) {
  const [entries, setEntries] = useState<CompletionHistoryEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  /** Per-entry "has no date" state, driving the Today chip vs. clear button; updated before a save lands. */
  const [draftNoDate, setDraftNoDate] = useState<Record<string, boolean>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [dateErrors, setDateErrors] = useState<Record<string, string>>({});
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState("");
  const [photoUploading, setPhotoUploading] = useState<Record<string, boolean>>({});
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({});
  const [activePhotoEntryId, setActivePhotoEntryId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  // Every edit saves on its own, so this brief per-row flash is the only
  // feedback that a date, note or photo change actually persisted.
  const [rowSaved, setRowSaved] = useState<Record<string, boolean>>({});

  const [showUndoConfirm, setShowUndoConfirm] = useState(false);
  /** The entry whose photo the user tapped Remove on, awaiting confirmation. */
  const [pendingPhotoRemoval, setPendingPhotoRemoval] = useState<string | null>(null);
  const { state, requestClose } = useExitAnimation();

  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rowSavedTimeouts = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Mirrors of state that async save code needs to read at the moment it
  // runs, rather than as captured by whichever render scheduled it.
  const entriesRef = useRef<CompletionHistoryEntry[] | null>(null);
  const draftNotesRef = useRef<Record<string, string>>({});
  /** The last note text the server accepted, per entry; a note is "dirty" when its draft differs. */
  const savedNotesRef = useRef<Record<string, string>>({});
  /** Debounce timers for note autosave, per entry. */
  const noteTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  /** The latest note save per entry (each one chained after the previous), while in flight. */
  const noteSaves = useRef<Record<string, Promise<boolean>>>({});
  /** Bumped per date save, so a slower earlier save can't overwrite a newer one's result. */
  const dateSaveSeq = useRef<Record<string, number>>({});
  const closingRef = useRef(false);
  /** The entry id of a confirmed photo removal in flight, so focus can be rescued once it settles. */
  const refocusAfterRemovalRef = useRef<string | null>(null);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // The confirm dialog can't hand focus back to the Remove button (it is
  // disabled while the delete runs, then unmounts with the photo), so once the
  // removal settles, keep focus inside this modal rather than letting it drop to <body>:
  // on that entry's Remove button if it survived (a failed removal), else the dialog.
  useEffect(() => {
    const entryId = refocusAfterRemovalRef.current;
    if (!entryId) return;
    if (Object.values(photoUploading).some(Boolean)) return;
    refocusAfterRemovalRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const removeButton = dialogRef.current?.querySelector<HTMLElement>(
      `[data-remove-photo-for="${entryId}"]`,
    );
    (removeButton ?? dialogRef.current)?.focus();
  }, [photoUploading, entries]);

  useEffect(() => {
    const savedTimeouts = rowSavedTimeouts.current;
    const timers = noteTimers.current;
    return () => {
      Object.values(savedTimeouts).forEach(clearTimeout);
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  /** Briefly flags an entry as "just saved", auto-clearing after a couple of seconds. */
  function flashRowSaved(entryId: string) {
    clearTimeout(rowSavedTimeouts.current[entryId]);
    setRowSaved((prev) => ({ ...prev, [entryId]: true }));
    rowSavedTimeouts.current[entryId] = setTimeout(() => {
      setRowSaved((prev) => ({ ...prev, [entryId]: false }));
    }, 2000);
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError(null);
      setStatusMessage("Loading completion history…");
      const result = await getSquareCompletionHistory(cardId, square.id);
      if (cancelled) return;

      if (!result.ok) {
        setLoadError(result.error);
        setEntries(null);
      } else {
        const notes = Object.fromEntries(
          result.entries.map((entry) => [entry.id, entry.note ?? ""]),
        );
        entriesRef.current = result.entries;
        draftNotesRef.current = notes;
        savedNotesRef.current = { ...notes };
        setEntries(result.entries);
        setDraftValues(
          Object.fromEntries(result.entries.map((entry) => [entry.id, entryDateInputValue(entry)])),
        );
        setDraftNoDate(
          Object.fromEntries(result.entries.map((entry) => [entry.id, entry.completedAt === null])),
        );
        setDraftNotes(notes);
        setDateErrors({});
        setNoteErrors({});
      }
      setLoading(false);
      setStatusMessage("");
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [cardId, square.id]);

  // Note textareas start at one row and grow to fit their content (see
  // `data-autogrow` below); this re-measures them whenever draft note text
  // changes, including the initial values loaded from Firestore.
  useLayoutEffect(() => {
    const textareas =
      dialogRef.current?.querySelectorAll<HTMLTextAreaElement>("textarea[data-autogrow]");
    textareas?.forEach((textarea) => {
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    });
  }, [draftNotes]);

  // `entries` itself stays in the server's newest-first order (what
  // `onEntriesChange` hands the grid); this is just a display-order copy,
  // oldest first, for the list below.
  const entriesAscending = entries ? [...entries].sort(compareCompletionsOldestFirst) : null;

  // A note counts as unsaved from the first keystroke until the server accepts
  // it, so this covers the typing pause, a save in flight and a failed one.
  useUnsavedChanges(
    entries?.some(
      (entry) => (draftNotes[entry.id] ?? entry.note ?? "").trim() !== (entry.note ?? "").trim(),
    ) ?? false,
  );

  /**
   * Closes the modal, first finishing any note save that is still waiting on
   * its typing pause or in flight. Stays open if one of those saves fails,
   * so the error and the typed text remain visible.
   */
  async function attemptClose() {
    if (closingRef.current) return;

    const pendingIds = Array.from(
      new Set([...Object.keys(noteTimers.current), ...Object.keys(noteSaves.current)]),
    );
    if (pendingIds.length === 0) {
      requestClose(onClose);
      return;
    }

    closingRef.current = true;
    setStatusMessage("Saving note…");
    try {
      const results = await Promise.all(pendingIds.map((entryId) => saveNote(entryId)));
      if (results.every(Boolean)) requestClose(onClose);
    } finally {
      closingRef.current = false;
      setStatusMessage("");
    }
  }

  useDialogA11y(dialogRef, () => void attemptClose());

  function handleDateChange(entry: CompletionHistoryEntry, value: string) {
    setDraftValues((prev) => ({ ...prev, [entry.id]: value }));
    // A cleared or half-typed date waits for a valid one; no save, no error.
    if (!isValidDateInputValue(value)) {
      const saved = entriesRef.current?.find((e) => e.id === entry.id);
      if (saved) setDraftNoDate((prev) => ({ ...prev, [entry.id]: saved.completedAt === null }));
      return;
    }
    setDraftNoDate((prev) => ({ ...prev, [entry.id]: false }));
    if (value === entryDateInputValue(entry)) {
      setDateErrors((prev) => withoutKey(prev, entry.id));
      return;
    }
    void saveDate(entry.id, value);
  }

  /** Removes the entry's date (`noDate`), or sets it to today. */
  function handleNoDateChange(entryId: string, noDate: boolean) {
    const value = noDate ? "" : todayDateInputValue();
    setDraftNoDate((prev) => ({ ...prev, [entryId]: noDate }));
    setDraftValues((prev) => ({ ...prev, [entryId]: value }));
    void saveDate(entryId, noDate ? null : value).then((ok) => {
      if (ok) return;
      // The save didn't go through, so restore the saved state.
      const saved = entriesRef.current?.find((entry) => entry.id === entryId);
      if (!saved) return;
      setDraftNoDate((prev) => ({ ...prev, [entryId]: saved.completedAt === null }));
      setDraftValues((prev) => ({ ...prev, [entryId]: entryDateInputValue(saved) }));
    });
  }

  /**
   * Saves a date-input value as the entry's date, or removes its date when
   * `null`. Resolves `false` only when the update itself failed and no newer
   * save for the entry has started since.
   */
  async function saveDate(entryId: string, value: string | null): Promise<boolean> {
    const seq = (dateSaveSeq.current[entryId] ?? 0) + 1;
    dateSaveSeq.current[entryId] = seq;
    const isLatest = () => dateSaveSeq.current[entryId] === seq;
    const completedAt = value === null ? null : dateInputValueToIso(value);
    let updated = false;

    try {
      const result = await updateSquareCompletionDate(cardId, square.id, entryId, completedAt);
      if (!isLatest()) return true;
      if (!result.ok) {
        setDateErrors((prev) => ({ ...prev, [entryId]: result.error }));
        return false;
      }
      updated = true;
      setDateErrors((prev) => withoutKey(prev, entryId));

      const refreshed = await getSquareCompletionHistory(cardId, square.id);
      if (!isLatest()) return true;
      // The date did save; if the refetch fails, apply it locally instead so
      // the row and the caller's "latest completion" still reflect it.
      // Like the server, an entry losing its date keeps its old date as
      // `loggedAt` if it had none, so it keeps its place in the order.
      const nextEntries = refreshed.ok
        ? refreshed.entries
        : (entriesRef.current ?? [])
            .map((entry) =>
              entry.id !== entryId
                ? entry
                : completedAt === null && !entry.loggedAt && entry.completedAt !== null
                  ? { ...entry, completedAt, loggedAt: entry.completedAt }
                  : { ...entry, completedAt },
            )
            .sort(compareCompletionsNewestFirst);
      entriesRef.current = nextEntries;
      setEntries(nextEntries);
      onEntriesChange?.(nextEntries);
      flashRowSaved(entryId);
      return true;
    } catch (error) {
      console.error("saveDate: failed to update completion date", error);
      if (!isLatest()) return true;
      setDateErrors((prev) => ({ ...prev, [entryId]: GENERIC_ERROR }));
      return updated;
    }
  }

  function handleNoteChange(entryId: string, value: string) {
    draftNotesRef.current = { ...draftNotesRef.current, [entryId]: value };
    setDraftNotes(draftNotesRef.current);
    clearTimeout(noteTimers.current[entryId]);
    noteTimers.current[entryId] = setTimeout(() => {
      void saveNote(entryId);
    }, NOTE_AUTOSAVE_DELAY_MS);
  }

  /**
   * Saves an entry's note now (cancelling its pending typing-pause save).
   * Chained after any save already in flight for that entry, so saves land
   * in order. Resolves `true` once the server has the current draft.
   */
  function saveNote(entryId: string): Promise<boolean> {
    clearTimeout(noteTimers.current[entryId]);
    delete noteTimers.current[entryId];

    const previous = noteSaves.current[entryId] ?? Promise.resolve(true);
    const next = previous.then(() => performNoteSave(entryId));
    noteSaves.current[entryId] = next;
    void next.finally(() => {
      if (noteSaves.current[entryId] === next) delete noteSaves.current[entryId];
    });
    return next;
  }

  async function performNoteSave(entryId: string): Promise<boolean> {
    const draft = draftNotesRef.current[entryId];
    if (draft === undefined || draft === savedNotesRef.current[entryId]) return true;

    try {
      const result = await updateSquareCompletionNote(cardId, square.id, entryId, draft);
      if (!result.ok) {
        setNoteErrors((prev) => ({ ...prev, [entryId]: result.error }));
        return false;
      }
      savedNotesRef.current = { ...savedNotesRef.current, [entryId]: draft };
      setEntries(
        (prev) =>
          prev?.map((entry) => (entry.id === entryId ? { ...entry, note: draft } : entry)) ?? prev,
      );
      setNoteErrors((prev) => withoutKey(prev, entryId));
      flashRowSaved(entryId);
      return true;
    } catch (error) {
      console.error("performNoteSave: failed to update completion note", error);
      setNoteErrors((prev) => ({ ...prev, [entryId]: GENERIC_ERROR }));
      return false;
    }
  }

  function openFilePicker(entryId: string) {
    setActivePhotoEntryId(entryId);
    fileInputRef.current?.click();
  }

  async function handlePhotoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const entryId = activePhotoEntryId;
    event.target.value = "";
    if (!file || !entryId) return;

    const typeError = photoTypeError(file);
    if (typeError) {
      setPhotoErrors((prev) => ({ ...prev, [entryId]: typeError }));
      return;
    }
    setPhotoErrors((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => id !== entryId)),
    );
    setPhotoUploading((prev) => ({ ...prev, [entryId]: true }));

    // try/finally so a thrown error (e.g. the request getting rejected
    // before the action even runs, such as exceeding the server's request
    // body limit) still clears the spinner instead of leaving it stuck
    // forever — this is what mobile photo uploads were hitting in practice.
    try {
      // Shrinks an oversized photo in the browser first; the spinner stays
      // up while this works.
      const prepared = await preparePhotoForUpload(file);
      if (!prepared.ok) {
        setPhotoErrors((prev) => ({ ...prev, [entryId]: prepared.error }));
        return;
      }

      const formData = new FormData();
      formData.append("photo", prepared.file);
      const result = await uploadSquareCompletionPhoto(cardId, square.id, entryId, formData);

      if (!result.ok) {
        setPhotoErrors((prev) => ({ ...prev, [entryId]: result.error }));
        return;
      }

      setEntries(
        (prev) =>
          prev?.map((entry) =>
            entry.id === entryId ? { ...entry, photoUrl: result.photoUrl } : entry,
          ) ?? prev,
      );
      flashRowSaved(entryId);
    } catch (error) {
      console.error("handlePhotoFileChange: failed to upload photo", error);
      setPhotoErrors((prev) => ({ ...prev, [entryId]: "Something went wrong. Try again." }));
    } finally {
      setPhotoUploading((prev) => ({ ...prev, [entryId]: false }));
    }
  }

  async function handleRemovePhoto(entryId: string) {
    setPhotoErrors((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([id]) => id !== entryId)),
    );
    setPhotoUploading((prev) => ({ ...prev, [entryId]: true }));

    try {
      const result = await removeSquareCompletionPhoto(cardId, square.id, entryId);

      if (!result.ok) {
        setPhotoErrors((prev) => ({ ...prev, [entryId]: result.error }));
        return;
      }

      setEntries(
        (prev) =>
          prev?.map((entry) =>
            entry.id === entryId ? { ...entry, photoUrl: undefined } : entry,
          ) ?? prev,
      );
      flashRowSaved(entryId);
    } catch (error) {
      console.error("handleRemovePhoto: failed to remove photo", error);
      setPhotoErrors((prev) => ({ ...prev, [entryId]: "Something went wrong. Try again." }));
    } finally {
      setPhotoUploading((prev) => ({ ...prev, [entryId]: false }));
    }
  }

  const pendingEntry = pendingPhotoRemoval
    ? entries?.find((entry) => entry.id === pendingPhotoRemoval)
    : undefined;

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center bg-black/50",
        state === "open"
          ? "[animation:fade-in_150ms_ease-out]"
          : "[animation:fade-out_150ms_ease-in_forwards]",
      )}
      onClick={() => void attemptClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Completion history for ${square.label}`}
        tabIndex={-1}
        data-state={state}
        className={cn(
          // overflow-x-hidden: this dialog is `fixed`, so it sits outside
          // <body>'s own overflow clipping (fixed elements are positioned
          // against the viewport, not the body box) — without its own
          // clip, anything inside that renders wider than expected (native
          // date-input rendering varies a lot by platform/browser) can
          // still force horizontal scroll on the whole page.
          "border-border bg-card text-card-foreground mx-4 flex max-h-[80vh] w-full max-w-md flex-col gap-3 overflow-x-hidden rounded-[var(--radius-sm)] border-2 p-4 focus-visible:outline-none sm:max-w-lg",
          state === "open"
            ? "[animation:pop-in_150ms_ease-out]"
            : "[animation:pop-out_150ms_ease-in_forwards]",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="flex flex-col text-sm font-bold sm:text-base">
            Completion history
            <span className="text-muted-foreground text-xs font-normal">{square.label}</span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            className="border-control-border bg-card text-card-foreground hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs leading-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            onClick={() => void attemptClose()}
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          <p role="status" className="sr-only">
            {statusMessage}
          </p>
          {loading && <p className="text-sm">Loading…</p>}

          {!loading && loadError && (
            <p role="alert" className="text-destructive text-sm">
              {loadError}
            </p>
          )}

          {!loading && !loadError && entries && entries.length === 0 && (
            <p className="[animation:fade-in_300ms_ease-out] text-sm">No completions yet.</p>
          )}

          {!loading && !loadError && entriesAscending && entriesAscending.length > 0 && (
            <ul className="flex flex-col gap-4">
              {entriesAscending.map((entry, index) => {
                const noDate = draftNoDate[entry.id] ?? entry.completedAt === null;
                const draftValue = draftValues[entry.id] ?? entryDateInputValue(entry);
                const entryLabel = `entry ${index + 1} of ${entriesAscending.length}`;
                const draftNote = draftNotes[entry.id] ?? entry.note ?? "";
                const dateError = dateErrors[entry.id];
                const noteError = noteErrors[entry.id];
                // Character count stays hidden until a note is most of the
                // way to the limit, so it doesn't clutter every short note.
                const showCounter = draftNote.length >= MAX_NOTE_LENGTH * 0.8;

                return (
                  <li
                    key={entry.id}
                    className="bg-muted flex w-full flex-col gap-3 rounded-[var(--radius-sm)] p-3 sm:p-4"
                  >
                    <div className="flex min-h-5 items-center justify-between gap-2">
                      <p
                        aria-hidden="true"
                        className="text-muted-foreground text-xs font-bold tracking-wide uppercase"
                      >
                        Entry {index + 1}
                      </p>
                      {rowSaved[entry.id] && (
                        <span
                          role="status"
                          className="text-muted-foreground flex [animation:fade-in_150ms_ease-out] items-center gap-1 text-xs"
                        >
                          <Check className="h-3 w-3" />
                          Saved
                        </span>
                      )}
                    </div>

                    {/* A fixed photo tile on the left — the thumbnail, or a
                        dashed Add photo tile when there's none, so every entry
                        has the same shape. Beside it: the date line (with the
                        photo's Replace / Remove icons at its end) and the note
                        under it, together as tall as the tile. On narrow
                        screens the icons wrap under the date. Native `<input
                        type="date">` rendering varies by platform — notably iOS
                        Safari can ignore `max-width` on it, especially with
                        larger system text sizes — so it keeps its own snug
                        width but may shrink (`min-w-0`); the dialog's
                        `overflow-x-hidden` catches anything that still
                        overflows. */}
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-start gap-3">
                        {entry.photoUrl ? (
                          <button
                            type="button"
                            aria-label={`View photo, ${entryLabel}`}
                            className="border-control-border hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background h-21 w-21 shrink-0 cursor-pointer overflow-hidden rounded-[var(--radius-sm)] border-2 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                            onClick={() => setLightboxUrl(entry.photoUrl ?? null)}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- signed Firebase Storage URL, not a static asset next/image's optimizer would help with. */}
                            <img
                              src={entry.photoUrl}
                              alt={`Photo for entry ${index + 1}`}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="border-control-border text-muted-foreground hover:border-secondary hover:text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background flex h-21 w-21 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-sm)] border-2 border-dashed text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                            disabled={photoUploading[entry.id]}
                            onClick={() => openFilePicker(entry.id)}
                          >
                            {photoUploading[entry.id] ? (
                              <Spinner className="h-5 w-5" />
                            ) : (
                              <Camera className="h-5 w-5" />
                            )}
                            Add photo
                          </button>
                        )}

                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* `max` also keeps the box snug: without it Chrome
                                sizes the year field for six digits (years run
                                to 275760), leaving a gap before the calendar
                                icon. Future dates are refused on save anyway. */}
                            <input
                              type="date"
                              aria-label={`Completion date, ${entryLabel}`}
                              max={todayDateInputValue()}
                              className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background w-auto max-w-full min-w-0 appearance-none rounded-[var(--radius-sm)] border-2 px-2 py-1.5 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                              value={draftValue}
                              onChange={(event) => handleDateChange(entry, event.target.value)}
                            />
                            {noDate ? (
                              <button
                                type="button"
                                aria-label={`Set date to today, ${entryLabel}`}
                                className={cn(DATE_CHIP_CLASS, "shrink-0 px-3 py-1.5 text-sm")}
                                onClick={() => handleNoDateChange(entry.id, false)}
                              >
                                Today
                              </button>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Clear date, ${entryLabel}`}
                                className={cn(
                                  DATE_CHIP_CLASS,
                                  DATE_CLEAR_BUTTON_CLASS,
                                  "h-8 w-8 shrink-0",
                                )}
                                onClick={() => handleNoDateChange(entry.id, true)}
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}

                            {/* Icon-only, with their text kept as the accessible
                                name and a hover tooltip. `after:` stretches each
                                36px button's tap target to 44px tall. */}
                            {entry.photoUrl && (
                              <div className="ml-auto flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Replace photo"
                                  className="text-muted-foreground hover:bg-card hover:text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                                  disabled={photoUploading[entry.id]}
                                  onClick={() => openFilePicker(entry.id)}
                                >
                                  {photoUploading[entry.id] ? (
                                    <Spinner className="h-4 w-4" />
                                  ) : (
                                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                                  )}
                                  <span className="sr-only">Replace photo</span>
                                </button>
                                <button
                                  type="button"
                                  title="Remove photo"
                                  data-remove-photo-for={entry.id}
                                  className="text-destructive hover:bg-card focus-visible:ring-ring focus-visible:ring-offset-background relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                                  disabled={photoUploading[entry.id]}
                                  onClick={() => setPendingPhotoRemoval(entry.id)}
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  <span className="sr-only">Remove photo</span>
                                </button>
                              </div>
                            )}
                          </div>
                          {dateError && (
                            <p role="alert" className="text-destructive text-xs">
                              {dateError}
                            </p>
                          )}
                          {noDate && (
                            <p className="text-muted-foreground text-xs">{NO_DATE_LABEL}</p>
                          )}

                          <textarea
                            aria-label={`Note, ${entryLabel}`}
                            className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background w-full resize-none overflow-hidden rounded-[var(--radius-sm)] border-2 px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                            placeholder="How did it go?"
                            maxLength={MAX_NOTE_LENGTH}
                            rows={1}
                            data-autogrow
                            value={draftNote}
                            onChange={(event) => handleNoteChange(entry.id, event.target.value)}
                            onBlur={() => void saveNote(entry.id)}
                          />
                          {noteError && (
                            <p role="alert" className="text-destructive text-xs">
                              {noteError}
                            </p>
                          )}
                          {showCounter && (
                            <span className="text-muted-foreground self-end text-xs">
                              {draftNote.length}/{MAX_NOTE_LENGTH}
                            </span>
                          )}
                        </div>
                      </div>
                      {photoErrors[entry.id] && (
                        <p role="alert" className="text-destructive text-xs">
                          {photoErrors[entry.id]}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {onUndo && (
          <div className="flex justify-start">
            <button
              type="button"
              className="text-destructive focus-visible:ring-ring focus-visible:ring-offset-background flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              onClick={() => setShowUndoConfirm(true)}
            >
              <Undo2 className="h-4 w-4" />
              Undo completion
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          tabIndex={-1}
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={handlePhotoFileChange}
        />
      </div>

      {lightboxUrl && <PhotoLightbox photoUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />}

      {showUndoConfirm && onUndo && (
        // Nested above this modal; as the topmost dialog it handles its own
        // Escape/Tab and restores focus here when it closes.
        <ConfirmDialog
          ariaLabel={`Undo completion of ${square.label}?`}
          message={
            <>
              Undo completion of <span className="font-bold">{square.label}</span>? This permanently
              deletes its completion history.
            </>
          }
          confirmLabel="Undo"
          zIndexClassName="z-[60]"
          onCancel={() => setShowUndoConfirm(false)}
          onConfirm={() => {
            setShowUndoConfirm(false);
            onUndo();
          }}
        />
      )}

      {pendingPhotoRemoval && (
        <ConfirmDialog
          ariaLabel="Remove photo?"
          message={
            <>
              Remove the photo from your{" "}
              {pendingEntry?.completedAt ? (
                <>
                  <span className="font-bold">{square.label}</span> entry (
                  {formatCompletionDate(pendingEntry.completedAt)})
                </>
              ) : (
                <>
                  undated <span className="font-bold">{square.label}</span> entry
                </>
              )}
              ? This can&apos;t be undone.
            </>
          }
          confirmLabel="Remove"
          zIndexClassName="z-[60]"
          onCancel={() => setPendingPhotoRemoval(null)}
          onConfirm={() => {
            setPendingPhotoRemoval(null);
            refocusAfterRemovalRef.current = pendingPhotoRemoval;
            void handleRemovePhoto(pendingPhotoRemoval);
          }}
        />
      )}
    </div>
  );
}
