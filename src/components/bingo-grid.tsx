"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, History } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Square } from "@/lib/firestore/cards";
import { getBingoLines, type BingoLine } from "@/lib/cards/progress";
import { computeClientProgress, isSquareDone } from "@/lib/cards/client-progress";
import {
  decrementSquareProgress,
  getSquareCompletionHistory,
  undoSquareCompletion,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { getFriendSquareCompletionHistory } from "@/app/dashboard/friends/[uid]/cards/[cardId]/actions";
import { compareCompletionsNewestFirst, latestCompletedAt } from "@/lib/completion-order";
import { formatCompletionDate, formatShortCompletionDate } from "@/lib/format-completion-date";
import { CompletionHistoryModal } from "@/components/completion-history-modal";
import { CompletionHistoryViewModal } from "@/components/completion-history-view-modal";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { HiddenSquareMarker } from "@/components/hidden-square-marker";
import { LogCompletionDialog } from "@/components/log-completion-dialog";
import { BingoCelebration } from "@/components/bingo-celebration";
import { Tooltip } from "@/components/ui/tooltip";

interface BingoGridProps {
  cardId: string;
  gridSize: number;
  squares: Square[];
  initialCompletedSquareIds: string[];
  initialCounts: Record<string, number>;
  initialLatestCompletionDates: Record<string, string>;
  /**
   * Renders the board for looking only — a friend's card, or the owner's
   * archived one. No square can be logged or undone, and counters show their
   * count without +/−; goal squares open their full labels and read-only
   * history, except those redacted for a friend, which show as obscured tiles
   * with nothing to open. The server actions still check access.
   */
  readOnly?: boolean;
  /**
   * The card owner's uid; needed with `readOnly` to load the history (a
   * friend's, or the current user's own for an archived card).
   */
  friendUid?: string;
}

/**
 * Returns `dates` with one square's footer date set to the newest dated entry,
 * or removed when none is dated.
 */
function withLatestDate(
  dates: Record<string, string>,
  squareId: string,
  entries: readonly CompletionHistoryEntry[],
): Record<string, string> {
  const next = { ...dates };
  const latest = latestCompletedAt(entries);
  if (latest === undefined) {
    delete next[squareId];
  } else {
    next[squareId] = latest;
  }
  return next;
}

/**
 * A COUNTER − waiting on its confirm. `entry` is the completion that will be
 * removed, or `null` when the history couldn't be read to name it.
 */
interface PendingRemoval {
  square: Square;
  entry: CompletionHistoryEntry | null;
}

/** The parenthetical naming which entry a COUNTER − will remove. */
function removalEntryLabel(entry: CompletionHistoryEntry | null): string {
  if (!entry) return "";
  return entry.completedAt ? ` (${formatCompletionDate(entry.completedAt)})` : " (undated)";
}

/**
 * Renders a bingo card's squares as a responsive, mobile-first CSS grid.
 * Tapping an incomplete CHECK square, or + on a COUNTER square, opens the log
 * form; tapping a completed CHECK square opens its history (with Undo).
 * COUNTER − asks for confirmation, naming the entry it will remove, before
 * deleting it. With `readOnly`, it's a look-don't-touch board whose goal
 * squares open their full labels and read-only history.
 */
export function BingoGrid({
  cardId,
  gridSize,
  squares,
  initialCompletedSquareIds,
  initialCounts,
  initialLatestCompletionDates,
  readOnly = false,
  friendUid,
}: BingoGridProps) {
  const [completedSquareIds, setCompletedSquareIds] = useState(
    () => new Set(initialCompletedSquareIds),
  );
  const [counts, setCounts] = useState<Record<string, number>>(() => ({ ...initialCounts }));
  const [latestCompletionDates, setLatestCompletionDates] = useState<Record<string, string>>(
    () => ({ ...initialLatestCompletionDates }),
  );
  const [pendingSquareIds, setPendingSquareIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [historySquare, setHistorySquare] = useState<Square | null>(null);
  // A friend's loaded history by square id, so reopening a square is instant. Only
  // successful loads are stored; a failure retries on the next open. Lives in state
  // (not a ref) because it is read during render to seed the modal.
  const [friendHistoryCache, setFriendHistoryCache] = useState<
    Record<string, CompletionHistoryEntry[]>
  >({});
  const [logSquare, setLogSquare] = useState<Square | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);

  const [celebrationTrigger, setCelebrationTrigger] = useState(0);
  const [newLines, setNewLines] = useState<BingoLine[]>([]);
  const previousLineKeysRef = useRef<Set<string> | null>(null);
  const [blackoutTrigger, setBlackoutTrigger] = useState(0);
  const previousBlackoutRef = useRef<boolean | null>(null);

  // Lifted to render time (not just inside the effect below) so the persistent
  // "BINGO!" indicator can reflect current state, not just newly-completed lines.
  const currentLines = useMemo(() => {
    const doneByPosition = new Map<number, boolean>();
    for (const square of squares) {
      doneByPosition.set(square.position, isSquareDone(square, completedSquareIds, counts));
    }
    return getBingoLines(gridSize, doneByPosition);
  }, [squares, completedSquareIds, counts, gridSize]);
  const hasBingo = currentLines.length > 0;

  // Lifted to render time (like currentLines above) so the persistent blackout
  // badge can reflect current state, not just newly-completed blackouts.
  const isBlackout = useMemo(
    () =>
      squares.length > 0 &&
      squares.every((square) => isSquareDone(square, completedSquareIds, counts)),
    [squares, completedSquareIds, counts],
  );

  const { completedCount, totalCount } = useMemo(
    () => computeClientProgress(squares, completedSquareIds, counts),
    [squares, completedSquareIds, counts],
  );
  const progressPercent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  useEffect(() => {
    const currentLineKeys = new Set(currentLines.map((line) => `${line.type}-${line.index}`));
    const previousLineKeys = previousLineKeysRef.current;
    previousLineKeysRef.current = currentLineKeys;

    const previousBlackout = previousBlackoutRef.current;
    previousBlackoutRef.current = isBlackout;

    // Seed on mount without celebrating lines/blackout that were already complete on load.
    if (previousLineKeys === null) return;

    const isNewBlackout = previousBlackout !== null && !previousBlackout && isBlackout;
    if (isNewBlackout) {
      setBlackoutTrigger((prev) => prev + 1);
      return;
    }

    const linesJustCompleted = currentLines.filter(
      (line) => !previousLineKeys.has(`${line.type}-${line.index}`),
    );
    if (linesJustCompleted.length > 0) {
      setNewLines(linesJustCompleted);
      setCelebrationTrigger((prev) => prev + 1);
    }
  }, [currentLines, isBlackout]);

  /** Refetches a square's completion history and updates its displayed latest date. */
  async function refreshLatestCompletionDate(squareId: string) {
    const result = await getSquareCompletionHistory(cardId, squareId);
    if (!result.ok) return;

    setLatestCompletionDates((prev) => withLatestDate(prev, squareId, result.entries));
  }

  const squaresByPosition = new Map(squares.map((square) => [square.position, square]));
  const slotCount = gridSize * gridSize;
  const slots = Array.from({ length: slotCount }, (_, position) => squaresByPosition.get(position));

  function setSquarePending(squareId: string, pending: boolean) {
    setPendingSquareIds((prev) => {
      const next = new Set(prev);
      if (pending) {
        next.add(squareId);
      } else {
        next.delete(squareId);
      }
      return next;
    });
  }

  /**
   * An incomplete CHECK square opens the log form; nothing is logged until
   * its Add. A completed one opens its history, where it can be undone.
   */
  function handleCheckTap(square: Square) {
    if (pendingSquareIds.has(square.id)) return;
    setError(null);

    if (completedSquareIds.has(square.id)) {
      setHistorySquare(square);
      return;
    }

    setLogSquare(square);
  }

  /** Applies a completion the log form just saved to the square it was logged for. */
  function handleLogged(square: Square, entry: CompletionHistoryEntry) {
    if (square.kind === "CHECK") {
      setCompletedSquareIds((prev) => new Set(prev).add(square.id));
    } else {
      setCounts((prev) => ({ ...prev, [square.id]: (prev[square.id] ?? 0) + 1 }));
    }
    // Fold the new entry into the square's current latest date; an undated
    // entry never replaces a dated one.
    setLatestCompletionDates((prev) =>
      withLatestDate(prev, square.id, [
        { id: "current", completedAt: prev[square.id] ?? null },
        entry,
      ]),
    );
  }

  /** Deletes a CHECK square's completion (confirmed in the history modal, which is closed first). */
  async function handleUndo(square: Square) {
    setHistorySquare(null);
    setError(null);
    setSquarePending(square.id, true);

    try {
      const result = await undoSquareCompletion(cardId, square.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }

      setCompletedSquareIds((prev) => {
        const next = new Set(prev);
        next.delete(square.id);
        return next;
      });
      setLatestCompletionDates((prev) => {
        const next = { ...prev };
        delete next[square.id];
        return next;
      });
    } catch (error) {
      console.error("handleUndo: failed to undo completion", error);
      setError("Something went wrong. Try again.");
    } finally {
      setSquarePending(square.id, false);
    }
  }

  async function handleProgressChange(square: Square, direction: "increment" | "decrement") {
    if (pendingSquareIds.has(square.id) || pendingRemoval) return;

    // + opens the log form; the count only goes up once its Add succeeds.
    if (direction === "increment") {
      setError(null);
      setLogSquare(square);
      return;
    }

    await requestRemoval(square);
  }

  /**
   * Opens the confirm for a COUNTER −, naming the entry that will go. That's
   * whichever sorts newest on the server (an undated entry sorts by when it
   * was logged), so it's read from the history rather than the footer date,
   * which only tracks the newest dated entry. If the history can't be read,
   * the confirm still opens, just without naming the entry.
   */
  async function requestRemoval(square: Square) {
    setError(null);
    setSquarePending(square.id, true);

    let entry: CompletionHistoryEntry | null = null;
    try {
      const result = await getSquareCompletionHistory(cardId, square.id);
      if (result.ok) {
        entry = [...result.entries].sort(compareCompletionsNewestFirst)[0] ?? null;
      }
    } catch (error) {
      console.error("requestRemoval: failed to read completion history", error);
    } finally {
      setSquarePending(square.id, false);
    }

    setPendingRemoval({ square, entry });
  }

  /** Removes a COUNTER square's latest entry, once its confirm is accepted. */
  async function handleDecrement(square: Square) {
    const previousCount = counts[square.id] ?? 0;
    setError(null);
    setSquarePending(square.id, true);
    setCounts((prev) => ({ ...prev, [square.id]: Math.max(previousCount - 1, 0) }));

    try {
      const result = await decrementSquareProgress(cardId, square.id);

      if (!result.ok) {
        setCounts((prev) => ({ ...prev, [square.id]: previousCount }));
        setError(result.error);
      } else {
        setCounts((prev) => ({ ...prev, [square.id]: result.count }));
        await refreshLatestCompletionDate(square.id);
      }
    } finally {
      setSquarePending(square.id, false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        role="progressbar"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${progressPercent}% complete`}
        className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
      >
        <div
          className="from-primary to-accent h-full rounded-full bg-gradient-to-r transition-[width] duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
      {celebrationTrigger > 0 && <BingoCelebration key={celebrationTrigger} lines={newLines} />}
      {blackoutTrigger > 0 && (
        <BingoCelebration key={`blackout-${blackoutTrigger}`} variant="blackout" />
      )}
      {(hasBingo || isBlackout) && (
        <div className="mx-auto flex items-center gap-1.5">
          {hasBingo && (
            <span
              role="status"
              className="bg-accent text-accent-foreground rounded-full px-3 py-1 text-xs font-bold tracking-wide uppercase shadow-sm"
            >
              Bingo!
            </span>
          )}
          {isBlackout && (
            <span
              role="status"
              className="border-primary from-accent via-primary to-accent text-primary-foreground rounded-full border-2 bg-gradient-to-r bg-[length:200%_100%] px-3 py-1 text-xs font-bold tracking-wide uppercase shadow-sm"
              style={{ animation: "blackout-glow 2s ease-in-out infinite" }}
            >
              Blackout!
            </span>
          )}
        </div>
      )}
      <div
        // overflow-x-clip (not hidden): a square's hover tooltip
        // (`Tooltip` in ui/tooltip.tsx) is `w-max` up to 16rem, wider than
        // any square, so on an edge column it geometrically extends past
        // the grid's box even though it's invisible until hover. Left
        // unclipped, that box still counts toward the document's
        // scrollable overflow, widening the page and forcing real
        // horizontal scroll on mobile (worse on iOS Safari, which doesn't
        // reliably honor `overflow-x: hidden` on body alone — see the
        // matching `html` rule in globals.css). Clipping only the x-axis
        // (not overflow-hidden, which would also clip the y-axis) keeps a
        // tooltip popping up above row 1 fully visible.
        //
        // The clip lives on this wrapper rather than the grid itself so it
        // can reach a little past the grid at sm+ (negative margin + equal
        // padding, so the squares themselves don't move): the completion
        // stamp straddles each square's top-right corner, and on the right
        // column it would otherwise be cut in half. The page's own px-4
        // gutter leaves room for that. sm:pt-4 makes room above row 1 for
        // the stamps' top halves, clear of the BINGO badge.
        className="overflow-x-clip sm:-mx-3 sm:px-3 sm:pt-4"
      >
        <div
          className="mx-auto grid w-full max-w-xl items-start gap-1.5 sm:gap-2 md:gap-3"
          style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
        >
          {slots.map((square, position) => (
            <BingoSquareCell
              key={square?.id ?? position}
              square={square}
              gridSize={gridSize}
              completed={square ? completedSquareIds.has(square.id) : false}
              count={square ? (counts[square.id] ?? 0) : 0}
              latestCompletionDate={square ? latestCompletionDates[square.id] : undefined}
              pending={square ? pendingSquareIds.has(square.id) : false}
              readOnly={readOnly}
              onCheckTap={handleCheckTap}
              onProgressChange={handleProgressChange}
              onViewHistory={setHistorySquare}
            />
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-destructive text-center text-sm">
          {error}
        </p>
      )}
      {historySquare && readOnly && friendUid && (
        <CompletionHistoryViewModal
          square={historySquare}
          loadHistory={() => getFriendSquareCompletionHistory(friendUid, cardId, historySquare.id)}
          initialEntries={friendHistoryCache[historySquare.id]}
          onLoaded={(entries) =>
            setFriendHistoryCache((prev) => ({ ...prev, [historySquare.id]: entries }))
          }
          onClose={() => setHistorySquare(null)}
        />
      )}
      {historySquare && !readOnly && (
        <CompletionHistoryModal
          cardId={cardId}
          square={historySquare}
          onClose={() => setHistorySquare(null)}
          onEntriesChange={(entries) => {
            setLatestCompletionDates((prev) => withLatestDate(prev, historySquare.id, entries));
          }}
          // Only a CHECK square can be undone as a whole; a counter's entries
          // come off one at a time with its − button.
          onUndo={historySquare.kind === "CHECK" ? () => handleUndo(historySquare) : undefined}
        />
      )}
      {pendingRemoval && (
        // Restores focus to the − button that opened it when it closes.
        <ConfirmDialog
          ariaLabel={`Remove latest entry for ${pendingRemoval.square.label}?`}
          message={
            <>
              Remove your latest entry for{" "}
              <span className="font-bold">{pendingRemoval.square.label}</span>
              {removalEntryLabel(pendingRemoval.entry)}? Its note and photo will be deleted too.
              This can&apos;t be undone.
            </>
          }
          confirmLabel="Remove"
          onCancel={() => setPendingRemoval(null)}
          onConfirm={() => {
            const { square } = pendingRemoval;
            setPendingRemoval(null);
            void handleDecrement(square);
          }}
        />
      )}
      {logSquare && (
        <LogCompletionDialog
          // Keyed so a different square always opens a fresh form (date
          // reset to today, no leftover photo or note).
          key={logSquare.id}
          cardId={cardId}
          square={logSquare}
          onClose={() => setLogSquare(null)}
          onLogged={(entry) => handleLogged(logSquare, entry)}
        />
      )}
    </div>
  );
}

/**
 * One consistent pink tint for every incomplete square — a per-square color
 * cycle was tried first but read as confusing rather than lively, so all
 * incomplete squares share this tint instead. Kept as a tint (not a solid
 * fill) so it stays visually distinct from the solid `bg-accent` free space
 * and solid `bg-success` completed/goal-reached squares. Contrast against
 * card-foreground label text for both light and dark mode is regression-
 * tested in `src/app/design-tokens.contrast.test.ts`.
 */
const INCOMPLETE_TINT_CLASS = "border-primary/40 bg-primary/10";

function BingoSquareCell({
  square,
  gridSize,
  completed,
  count,
  latestCompletionDate,
  pending,
  readOnly,
  onCheckTap,
  onProgressChange,
  onViewHistory,
}: {
  square: Square | undefined;
  gridSize: number;
  completed: boolean;
  count: number;
  latestCompletionDate: string | undefined;
  pending: boolean;
  readOnly: boolean;
  onCheckTap: (square: Square) => void;
  onProgressChange: (square: Square, direction: "increment" | "decrement") => void;
  onViewHistory: (square: Square) => void;
}) {
  const label = square?.label;
  const isDone = completed || (square?.kind === "COUNTER" && count >= square.goal);
  const previousDoneRef = useRef(isDone);
  const [justCompleted, setJustCompleted] = useState(false);

  useEffect(() => {
    if (isDone && !previousDoneRef.current) {
      setJustCompleted(true);
    }
    previousDoneRef.current = isDone;
  }, [isDone]);

  // A state setter (not a plain useRef) doubling as the ref callback: the
  // shared Tooltip renders its wrapped children directly (no DOM node) when
  // `isLabelTruncated` is false and wraps them in a real `<span>` once it's
  // true, which changes this element's type across that render and forces
  // React to unmount/remount it. A useRef+useEffect(deps: [label]) pair
  // wouldn't reattach the ResizeObserver to that new node since `label`
  // itself didn't change; tracking the node in state re-runs the effect below
  // whenever it does.
  const [labelElement, setLabelElement] = useState<HTMLSpanElement | null>(null);
  const [isLabelTruncated, setIsLabelTruncated] = useState(false);

  useEffect(() => {
    if (!labelElement) return;

    function checkTruncation() {
      if (!labelElement) return;
      setIsLabelTruncated(labelElement.scrollHeight > labelElement.clientHeight + 1);
    }

    checkTruncation();

    const observer = new ResizeObserver(checkTruncation);
    observer.observe(labelElement);
    return () => observer.disconnect();
  }, [labelElement, label]);

  if (!square) {
    // Defensive: a slot without a matching square (shouldn't happen per the
    // data model, but a card must never crash rendering over it).
    return (
      <div className="border-border aspect-square rounded-[var(--radius-sm)] border-2 border-dashed" />
    );
  }

  const { isFreeSpace, kind, goal } = square;
  const row = Math.floor(square.position / gridSize) + 1;
  const col = (square.position % gridSize) + 1;
  const isCheckInteractive = kind === "CHECK" && !isFreeSpace;
  const isCounter = kind === "COUNTER" && !isFreeSpace;
  const goalReached = isCounter && count >= goal;
  const isPartial = isCounter && count > 0 && !goalReached;

  // min-h-0: `aspect-square` alone only sets a preferred height — its
  // automatic minimum still grows the box to fit its content, so a busy
  // COUNTER square (label + count row + date) stretched taller than its row
  // neighbours. Zeroing the minimum keeps every square a true square; the
  // label's line clamp and the compact footer below keep content inside it.
  // (Not overflow-hidden: that would clip the label's hover tooltip and the
  // completion stamp, which both sit partly outside the square.)
  const sharedClassName = cn(
    "group relative flex aspect-square min-h-0 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] border-2 p-1 text-center transition-colors duration-200 sm:gap-1 sm:p-2",
    isFreeSpace
      ? "border-accent bg-accent text-accent-foreground"
      : completed || goalReached
        ? "border-success bg-success text-success-foreground"
        : isPartial
          ? "border-success bg-success/20 text-card-foreground"
          : cn(INCOMPLETE_TINT_CLASS, "text-card-foreground"),
  );

  if (isFreeSpace) {
    return (
      <div className={sharedClassName}>
        <span className="text-lg sm:text-xl" aria-hidden="true">
          ⭐
        </span>
        <span className="text-[0.6rem] font-bold tracking-wide uppercase sm:text-xs">
          Free space
        </span>
      </div>
    );
  }

  const renderLabel = (clampClass: string, textSizeClass: string) => (
    <Tooltip label={isLabelTruncated ? label : undefined} className="block w-full">
      <span
        ref={setLabelElement}
        className={cn(
          clampClass,
          textSizeClass,
          "max-w-full leading-tight font-medium break-words",
        )}
      >
        {label}
      </span>
    </Tooltip>
  );

  // One line: history icon + short date ("Sep 18, 2026"). The visible
  // "Completed:"/"Last completed:" prefix is dropped (the icon carries that
  // meaning) but kept in the accessible name with the full date. Below sm
  // only the icon shows — a mobile square has no room for the date text.
  // The invisible ::after grows the tap target past the 12px icon without
  // moving anything (about 28x24px below sm). It never extends up over the
  // -/+ row or the CHECK body button; it grows sideways and down into the
  // square's padding instead.
  // With no date it stays icon-only at every breakpoint.
  const historyDateButton = (label: string, completedAt: string | undefined) => (
    <button
      type="button"
      className="focus-visible:ring-ring focus-visible:ring-offset-background relative flex shrink-0 items-center justify-center gap-1 text-[0.55rem] leading-tight whitespace-nowrap italic after:absolute after:-inset-x-2 after:-top-0.5 after:-bottom-2.5 after:content-[''] hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:text-[0.6rem] sm:after:-inset-x-1 sm:after:-bottom-1"
      aria-label={
        completedAt
          ? `${label} ${formatCompletionDate(completedAt)}`
          : `${label.replace(/:$/, "")}, no date`
      }
      onClick={(event) => {
        event.stopPropagation();
        onViewHistory(square);
      }}
    >
      <History aria-hidden="true" className="h-3 w-3 shrink-0" />
      {completedAt && (
        <span className="hidden sm:inline">{formatShortCompletionDate(completedAt)}</span>
      )}
    </button>
  );

  // Small star centered above a custom center square's label, echoing the
  // standard free space's layout so it reads as the centerpiece.
  const customMarker = square.isCustomFreeSpace ? (
    <span aria-hidden="true" className="shrink-0 text-xs leading-none sm:text-sm">
      🌟
    </span>
  ) : null;

  // A sticker-style badge straddling the square's top-right corner, so it
  // never sits on top of the label text the way an inset checkmark did. The
  // grid's wrapper leaves room for the part that hangs outside the square.
  // Hidden below sm: mobile squares are too small for it to read as anything
  // but clutter, and the solid success fill already says "done".
  const completionStamp = (
    <span
      aria-hidden="true"
      className="bg-success-foreground text-success ring-success pointer-events-none absolute -top-2 -right-2 z-[1] hidden h-5 w-5 items-center justify-center rounded-full shadow-sm ring-2 sm:flex"
    >
      <Check className="h-3 w-3" strokeWidth={3.5} />
    </span>
  );

  // Glanceable progress toward the goal, drawn in the square's bottom padding
  // so it takes no height from the content above. Sets an in-progress square
  // apart from a finished one at a glance.
  const partialBar = isPartial ? (
    <div
      aria-hidden="true"
      className="bg-success/25 pointer-events-none absolute inset-x-1.5 bottom-px h-[3px] overflow-hidden rounded-full sm:inset-x-2.5 sm:bottom-0.5 sm:h-1"
    >
      <div
        className="bg-success h-full rounded-full transition-[width] duration-300 ease-out"
        style={{ width: `${Math.round((count / goal) * 100)}%` }}
      />
    </div>
  ) : null;

  // A friend's view of a square its owner hides: progress only, nothing to
  // open. The focusable part sits inside the square's padding, so the grid's
  // x-axis clip can't cut off its focus ring on the outer columns.
  if (square.isRedacted) {
    const status = isCounter ? `${count}/${goal}` : completed ? "completed" : "not completed yet";
    return (
      <div className={sharedClassName}>
        {isDone && completionStamp}
        <div
          role="img"
          tabIndex={0}
          className="focus-visible:ring-ring focus-visible:ring-offset-background flex min-h-0 w-full flex-1 flex-col items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:gap-0.5"
          aria-label={`Row ${row} of ${gridSize}, column ${col} of ${gridSize}: hidden square — ${status}`}
        >
          <span className="text-sm leading-none sm:text-xl">🙈</span>
          <span className="text-[0.6rem] leading-tight font-bold sm:text-xs">Hidden</span>
          {isCounter && (
            <span className="text-[0.6rem] leading-tight font-bold sm:text-xs">
              {count}/{goal}
            </span>
          )}
        </div>
        {partialBar}
      </div>
    );
  }

  // The owner's own hidden square: it reads as usual, plus a marker. Screen
  // readers get it from the body button's name, or, on a counter without one,
  // from text after the label.
  const hiddenMarker = square.hiddenFromFriends ? <HiddenSquareMarker /> : null;
  const hiddenSuffix = square.hiddenFromFriends ? ", hidden from friends" : "";

  if (isCounter) {
    return (
      <div
        className={cn(
          sharedClassName,
          justCompleted && "[animation:square-complete-bounce_300ms_ease-out]",
        )}
        onAnimationEnd={() => setJustCompleted(false)}
      >
        {hiddenMarker}
        {goalReached && completionStamp}
        {/* The label takes whatever height the footer leaves and centers in
            it, so the count row and date stay pinned to the bottom edge. 2
            lines (not 3) below sm: a COUNTER square already spends height
            on the +/- row and, once it has history, the icon-only history
            button, so a 3-line label doesn't fit a mobile-width square. The
            full label is available in the tooltip or, on a friend’s
            card, by tapping the label. */}
        {readOnly ? (
          <button
            type="button"
            className="focus-visible:ring-ring focus-visible:ring-offset-background flex min-h-0 w-full flex-1 cursor-pointer items-center justify-center focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            aria-label={`Row ${row} of ${gridSize}, column ${col} of ${gridSize}: ${label}${hiddenSuffix} — ${count}/${goal}, tap to view`}
            onClick={() => onViewHistory(square)}
          >
            {renderLabel("line-clamp-2 sm:line-clamp-3", "text-[0.6rem] sm:text-xs")}
          </button>
        ) : (
          <div className="flex min-h-0 w-full flex-1 items-center justify-center">
            {renderLabel("line-clamp-2 sm:line-clamp-3", "text-[0.6rem] sm:text-xs")}
            {square.hiddenFromFriends && <span className="sr-only">Hidden from friends</span>}
          </div>
        )}
        <div className="flex shrink-0 flex-col items-center gap-0.5">
          <div className="flex items-center gap-1.5">
            {readOnly ? (
              <span className="text-[0.6rem] font-bold sm:text-xs">
                {count}/{goal}
              </span>
            ) : (
              <>
                <button
                  type="button"
                  className="focus-visible:ring-ring focus-visible:ring-offset-background text-sm leading-none transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-wait aria-disabled:opacity-70 sm:text-base"
                  aria-label={`Row ${row} of ${gridSize}, column ${col} of ${gridSize}: Decrease progress on ${label}`}
                  aria-disabled={pending}
                  disabled={count <= 0}
                  onClick={() => onProgressChange(square, "decrement")}
                >
                  −
                </button>
                <span aria-live="polite" className="text-[0.6rem] font-bold sm:text-xs">
                  {count}/{goal}
                </span>
                <button
                  type="button"
                  className="focus-visible:ring-ring focus-visible:ring-offset-background text-sm leading-none transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-wait aria-disabled:opacity-70 sm:text-base"
                  aria-label={`Row ${row} of ${gridSize}, column ${col} of ${gridSize}: Increase progress on ${label}`}
                  aria-disabled={pending}
                  disabled={count >= goal}
                  onClick={() => onProgressChange(square, "increment")}
                >
                  +
                </button>
              </>
            )}
          </div>
          {count > 0 && historyDateButton("Last completed:", latestCompletionDate)}
        </div>
        {partialBar}
      </div>
    );
  }

  // 3 lines (not 4) below sm: a 4-line label plus the history icon doesn't
  // fit a mobile-width square. The full label is available in the tooltip or
  // by tapping a goal on a friend’s card. The star above a custom center
  // square takes up one more line.
  const content = (
    <>
      {customMarker}
      {renderLabel(
        square.isCustomFreeSpace ? "line-clamp-2 sm:line-clamp-3" : "line-clamp-3 sm:line-clamp-4",
        "text-[0.65rem] sm:text-xs",
      )}
    </>
  );

  if (!isCheckInteractive) {
    return <div className={sharedClassName}>{content}</div>;
  }

  if (readOnly) {
    return (
      <div className={sharedClassName}>
        {hiddenMarker}
        {completed && completionStamp}
        <button
          type="button"
          className="focus-visible:ring-ring focus-visible:ring-offset-background flex w-full flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          aria-label={`Row ${row} of ${gridSize}, column ${col} of ${gridSize}: ${label}${hiddenSuffix} — ${completed ? "completed" : "not completed yet"}, tap to view`}
          onClick={() => onViewHistory(square)}
        >
          {content}
        </button>
        {completed && historyDateButton("Completed:", latestCompletionDate)}
      </div>
    );
  }

  return (
    <div
      className={cn(
        sharedClassName,
        justCompleted && "[animation:square-complete-bounce_300ms_ease-out]",
      )}
      onAnimationEnd={() => setJustCompleted(false)}
    >
      {hiddenMarker}
      {completed && completionStamp}
      <button
        type="button"
        className="focus-visible:ring-ring focus-visible:ring-offset-background flex w-full flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 transition-transform duration-150 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 aria-disabled:cursor-wait aria-disabled:opacity-70"
        aria-pressed={completed}
        aria-label={`Row ${row} of ${gridSize}, column ${col} of ${gridSize}: ${label}${square.isCustomFreeSpace ? ", center goal" : ""}${hiddenSuffix} — ${completed ? "completed, tap to view" : "not completed, tap to log"}`}
        aria-disabled={pending}
        onClick={() => onCheckTap(square)}
      >
        {content}
      </button>
      {completed && historyDateButton("Completed:", latestCompletionDate)}
    </div>
  );
}
