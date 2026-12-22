"use client";

import { useEffect, useRef, useState } from "react";
import type { Square } from "@/lib/firestore/cards";
import type { CompletionHistoryResult } from "@/app/dashboard/cards/[id]/play/actions";
import type { CompletionHistoryEntry } from "@/lib/completion-history";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { compareCompletionsNewestFirst } from "@/lib/completion-order";
import { formatCompletionDate, NO_DATE_LABEL } from "@/lib/format-completion-date";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useExitAnimation } from "@/lib/use-exit-animation";
import { cn } from "@/lib/utils";

const GENERIC_ERROR = "Something went wrong. Try again.";

interface CompletionHistoryViewModalProps {
  square: Square;
  /** Fetches the square's entries; the caller binds it to the right (friend) action. */
  loadHistory: () => Promise<CompletionHistoryResult>;
  onClose: () => void;
  /** Entries already loaded earlier; shown at once, skipping `loadHistory`. */
  initialEntries?: CompletionHistoryEntry[];
  /** Called with the entries after a successful load, so the caller can cache them. */
  onLoaded?: (entries: CompletionHistoryEntry[]) => void;
}

/**
 * Read-only modal listing a square's completion history, newest first. Used
 * for a friend's card and for the owner's archived card, so it offers no way
 * to edit, add, remove or undo.
 */
export function CompletionHistoryViewModal({
  square,
  loadHistory,
  onClose,
  initialEntries,
  onLoaded,
}: CompletionHistoryViewModalProps) {
  // Decided once at mount: caching `onLoaded` data must not skip or redo this open's fetch.
  const [hasInitial] = useState(initialEntries !== undefined);
  const [entries, setEntries] = useState<CompletionHistoryEntry[] | null>(
    initialEntries ? [...initialEntries].sort(compareCompletionsNewestFirst) : null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!hasInitial);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const { state, requestClose } = useExitAnimation();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Held in a ref so an inline `loadHistory` closure doesn't refetch on every render.
  const loadHistoryRef = useRef(loadHistory);
  const onLoadedRef = useRef(onLoaded);

  useEffect(() => {
    loadHistoryRef.current = loadHistory;
    onLoadedRef.current = onLoaded;
  }, [loadHistory, onLoaded]);

  useEffect(() => {
    if (hasInitial) return;
    let cancelled = false;

    async function load() {
      try {
        const result = await loadHistoryRef.current();
        if (cancelled) return;
        if (result.ok) {
          const sorted = [...result.entries].sort(compareCompletionsNewestFirst);
          setEntries(sorted);
          onLoadedRef.current?.(sorted);
        } else {
          setLoadError(result.error);
        }
      } catch (error) {
        console.error("CompletionHistoryViewModal: failed to load history", error);
        if (!cancelled) setLoadError(GENERIC_ERROR);
      }
      if (!cancelled) setLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [square.id, hasInitial]);

  const close = () => requestClose(onClose);
  useDialogA11y(dialogRef, close);

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center bg-black/50",
        state === "open"
          ? "[animation:fade-in_150ms_ease-out]"
          : "[animation:fade-out_150ms_ease-in_forwards]",
      )}
      onClick={close}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Completion history for ${square.label}`}
        tabIndex={-1}
        data-state={state}
        className={cn(
          "border-border bg-card text-card-foreground mx-4 flex max-h-[80vh] w-full max-w-md flex-col gap-3 overflow-x-hidden rounded-[var(--radius-sm)] border-2 p-4 focus-visible:outline-none sm:max-w-lg",
          state === "open"
            ? "[animation:pop-in_150ms_ease-out]"
            : "[animation:pop-out_150ms_ease-in_forwards]",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="flex min-w-0 flex-col text-sm font-bold sm:text-base">
            Completion history
            <span className="text-muted-foreground text-xs font-normal break-words whitespace-pre-wrap">
              {square.label}
            </span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            className="border-control-border bg-card text-card-foreground hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs leading-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            onClick={close}
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          <p role="status" className="sr-only">
            {loading ? "Loading completion history…" : ""}
          </p>
          {loading && <p className="text-sm">Loading…</p>}

          {!loading && loadError && (
            <p role="alert" className="text-destructive text-sm">
              {loadError}
            </p>
          )}

          {!loading && !loadError && entries && entries.length === 0 && (
            <p className="[animation:fade-in_300ms_ease-out] text-sm">No completions logged yet.</p>
          )}

          {!loading && !loadError && entries && entries.length > 0 && (
            <ul className="flex flex-col gap-3">
              {entries.map((entry, index) => (
                <li
                  key={entry.id}
                  className="bg-muted flex w-full flex-col gap-2 rounded-[var(--radius-sm)] p-2"
                >
                  {entry.completedAt ? (
                    <time dateTime={entry.completedAt} className="text-sm font-semibold">
                      {formatCompletionDate(entry.completedAt)}
                    </time>
                  ) : (
                    <span className="text-muted-foreground text-sm font-semibold">
                      {NO_DATE_LABEL}
                    </span>
                  )}
                  {entry.note && (
                    <p className="text-sm break-words whitespace-pre-wrap">{entry.note}</p>
                  )}
                  {entry.photoUrl && (
                    <button
                      type="button"
                      aria-label={`View photo, entry ${index + 1} of ${entries.length}`}
                      className="border-control-border focus-visible:ring-ring focus-visible:ring-offset-background cursor-pointer self-start overflow-hidden rounded-[var(--radius-sm)] border focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                      onClick={() => setLightboxUrl(entry.photoUrl ?? null)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed Firebase Storage URL, not a static asset next/image's optimizer would help with. */}
                      <img
                        src={entry.photoUrl}
                        alt={`Photo for entry ${index + 1}`}
                        className="h-12 w-12 object-cover"
                      />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {lightboxUrl && <PhotoLightbox photoUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
    </div>
  );
}
