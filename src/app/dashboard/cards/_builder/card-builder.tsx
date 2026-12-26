"use client";

import * as React from "react";
import { unstable_rethrow, useSearchParams } from "next/navigation";
import { onEarlyPopState } from "@/lib/leave-popstate";
import { useLeaveGuard, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { CardSettingsStep, type CardSettingsStepHandle } from "./card-settings-step";
import {
  assignPositions,
  attachExistingIds,
  attachExistingPositions,
  type PositionedSquareDraft,
} from "./positions";
import { ReviewStep } from "./review-step";
import { SquareEntryStep, type SquareEntryStepHandle } from "./square-entry-step";
import type { CardSettings, SaveCardResult, SquareDraft } from "./types";
import { hasUnsavedChanges, type BuilderValues } from "./unsaved";

type Step = 1 | 2 | 3;

const DEFAULT_SETTINGS: CardSettings = {
  name: "",
  gridSize: 5,
  hasFreeSpace: true,
  layout: "RANDOM",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

function toSquareDrafts(squares: PositionedSquareDraft[]): SquareDraft[] {
  return squares.map(({ label, kind, goal, hiddenFromFriends }) => ({
    label,
    kind,
    goal,
    ...(hiddenFromFriends && { hiddenFromFriends: true }),
  }));
}

// Each step gets its own browser history entry, so browser back and forward
// (and the back swipe on phones) move between steps instead of leaving the
// builder. An entry records which builder load made it (`mount`, so entries
// left over from before a refresh can be told apart), its place among this
// load's entries (`index`) and the step it shows.
const HISTORY_KEY = "cardBuilder";

type HistoryEntry = { mount: string; index: number; step: Step };

function readHistoryEntry(state: unknown): HistoryEntry | null {
  if (!state || typeof state !== "object" || !(HISTORY_KEY in state)) return null;
  const entry = (state as Record<string, unknown>)[HISTORY_KEY];
  if (!entry || typeof entry !== "object") return null;
  const { mount, index, step } = entry as Record<string, unknown>;
  if (typeof mount !== "string" || typeof index !== "number") return null;
  if (step !== 1 && step !== 2 && step !== 3) return null;
  return { mount, index, step };
}

function writeHistoryEntry(method: "pushState" | "replaceState", entry: HistoryEntry) {
  const url = new URL(window.location.href);
  if (entry.step === 1) url.searchParams.delete("step");
  else url.searchParams.set("step", String(entry.step));
  // Only the builder's own key goes in: Next.js copies its router state into
  // the entry itself when the state passed in doesn't already carry it.
  window.history[method]({ [HISTORY_KEY]: entry }, "", `${url.pathname}${url.search}${url.hash}`);
}

// A copy of the browser's current entry, state and URL both. By the time a
// popstate says the user left, the browser is on the other page's entry, so
// putting the builder's back takes a copy made beforehand.
type SavedEntry = { state: Record<string, unknown>; url: string };

/**
 * Copies the current entry, which must be the builder's. An entry made by a
 * plain hash link starts without Next.js's router state; it's the same page, so
 * the previous copy's is kept. Pushed back without it, the entry would be given
 * the other page's instead.
 */
function copyEntry(previous: SavedEntry | null): SavedEntry {
  return { state: { ...previous?.state, ...window.history.state }, url: window.location.href };
}

/**
 * Whether the browser is on another page's entry. The step lives in the query
 * string, so every entry of the builder's shares one pathname.
 */
function hasLeft(builderEntry: SavedEntry | null): boolean {
  return builderEntry !== null && new URL(builderEntry.url).pathname !== window.location.pathname;
}

/** Whether an error is one Next.js throws to navigate, such as a redirect. */
function isNextNavigation(error: unknown): boolean {
  try {
    unstable_rethrow(error);
    return false;
  } catch {
    return true;
  }
}

export function CardBuilder({
  mode = "create",
  initialSettings,
  initialSquares,
  onSave,
  onSaveDraft,
  draft,
}: {
  mode?: "create" | "edit";
  initialSettings?: CardSettings;
  initialSquares?: PositionedSquareDraft[];
  onSave: (settings: CardSettings, squares: PositionedSquareDraft[]) => Promise<SaveCardResult>;
  /** Create mode only: saves the card as a draft instead of publishing it. */
  onSaveDraft?: (settings: CardSettings, squares: SquareDraft[]) => Promise<SaveCardResult>;
  /** Reopening a saved draft: its squares in entry order and the step to start on. */
  draft?: { squares: SquareDraft[]; step: Step; positionedSquares?: PositionedSquareDraft[] };
}) {
  const draftSaver = mode === "create" ? onSaveDraft : undefined;
  const initialStep: Step = draft?.step ?? 1;
  const [step, setStep] = React.useState<Step>(initialStep);
  const [settings, setSettings] = React.useState<CardSettings>(initialSettings ?? DEFAULT_SETTINGS);
  const [squares, setSquares] = React.useState<SquareDraft[]>(() =>
    initialSquares ? toSquareDrafts(initialSquares) : (draft?.squares ?? []),
  );
  const [positionedSquares, setPositionedSquares] = React.useState<PositionedSquareDraft[]>(
    draft?.positionedSquares ?? [],
  );

  const settingsStepRef = React.useRef<CardSettingsStepHandle>(null);
  const squaresStepRef = React.useRef<SquareEntryStepHandle>(null);
  const mountRef = React.useRef("");
  const historyIndexRef = React.useRef(0);
  const entryRef = React.useRef<SavedEntry | null>(null);

  const [loaded] = React.useState<BuilderValues>({ settings, squares });
  const typedRef = React.useRef(loaded);
  const isDirtyRef = React.useRef(false);
  const [isDirty, setIsDirty] = React.useState(false);
  const { release } = useUnsavedChanges(isDirty);
  const leaveGuard = useLeaveGuard();

  // The steps call this on every keystroke, so what's typed goes in a ref and
  // the builder only re-renders when the answer changes.
  const reportValues = (values: Partial<BuilderValues>) => {
    typedRef.current = { ...typedRef.current, ...values };
    const next = hasUnsavedChanges(loaded, typedRef.current);
    if (next === isDirtyRef.current) return;
    isDirtyRef.current = next;
    setIsDirty(next);
  };

  // Every save goes through here, so the guard is off by the time the redirect
  // after a successful one leaves the page. A save that never reached the server
  // is reported like a refused one: left to throw, it would swap the builder for
  // the error page, along with everything typed.
  const save = async (submit: () => Promise<SaveCardResult>): Promise<SaveCardResult> => {
    try {
      const result = await submit();
      if (!result || result.ok) release();
      return result;
    } catch (error) {
      // A redirect, which is how the actions succeed, rejects their promise.
      if (isNextNavigation(error)) {
        release();
        throw error;
      }
      console.error("CardBuilder: save failed", error);
      return { ok: false, error: "Something went wrong. Try again." };
    }
  };
  const saveDraft = (nextSettings: CardSettings, nextSquares: SquareDraft[]) =>
    save(async () => draftSaver?.(nextSettings, nextSquares));

  const finishSquares = (nextSquares: SquareDraft[]) => {
    setSquares(nextSquares);
    // Positions are assigned once here, when the card's contents are
    // finalized, so a RANDOM card's layout stays put through review
    // (and later, once persisted, on every future visit). In edit mode,
    // grid size and free space are locked, so the square count never
    // changes — re-attach each square to its original position instead
    // of reshuffling, but only when the layout hasn't changed; if the
    // user flipped RANDOM/SET during the edit, fall through to
    // assignPositions so the new layout actually takes effect.
    if (mode === "edit" && !initialSquares) {
      throw new Error("CardBuilder: mode is 'edit' but initialSquares was not provided");
    }
    const layoutUnchanged = mode === "edit" && settings.layout === initialSettings?.layout;
    const positioned =
      layoutUnchanged && initialSquares
        ? attachExistingPositions(nextSquares, initialSquares)
        : assignPositions(nextSquares, settings);
    // Even when the squares move, each one keeps its id: its completions are
    // stored under it.
    setPositionedSquares(
      mode === "edit" && initialSquares
        ? attachExistingIds(positioned, initialSquares)
        : positioned,
    );
  };

  // A refresh or a shared link to a later step starts over at the first step
  // (the data for later steps only lives in memory), so the entry this page
  // loaded on is claimed for the step actually shown. On a full page load this
  // effect runs before Next.js patches history.replaceState (in its root
  // effect), and writing then would drop the router state Next.js needs to
  // handle back to this entry without reloading; the timeout waits for it.
  React.useEffect(() => {
    mountRef.current ||= Math.random().toString(36).slice(2);
    entryRef.current = copyEntry(null);
    const timer = window.setTimeout(() => {
      historyIndexRef.current = 0;
      writeHistoryEntry("replaceState", { mount: mountRef.current, index: 0, step: initialStep });
      entryRef.current = copyEntry(entryRef.current);
    });
    return () => window.clearTimeout(timer);
  }, [initialStep]);

  // Next.js rewrites the entry with its updated router state once it has
  // rendered a URL change, which gives `useSearchParams` a new value in the
  // same commit; by the time this effect runs, the entry is up to date.
  const searchParams = useSearchParams();
  React.useEffect(() => {
    if (!hasLeft(entryRef.current)) entryRef.current = copyEntry(entryRef.current);
  }, [searchParams]);

  /** Writes one of the builder's entries and keeps the saved copy current. */
  const writeEntry = (method: "pushState" | "replaceState", entry: HistoryEntry) => {
    writeHistoryEntry(method, entry);
    entryRef.current = copyEntry(entryRef.current);
  };

  const goForward = (next: Step) => {
    historyIndexRef.current += 1;
    writeEntry("pushState", {
      mount: mountRef.current,
      index: historyIndexRef.current,
      step: next,
    });
    setStep(next);
  };

  // The in-card Back buttons rewind history like browser back does, so the
  // two never disagree; the popstate handler below then shows the step.
  const goBack = (previous: Step) => {
    if (historyIndexRef.current > 0) {
      window.history.back();
      return;
    }
    // Opened on a later step (a reopened draft): there's no earlier entry of
    // ours to go back to, so this entry becomes the earlier step instead.
    writeEntry("replaceState", { mount: mountRef.current, index: 0, step: previous });
    setStep(previous);
  };

  // Browser forward goes through the same checks as Next, one step at a time.
  // Returns the step reached, or null if the current step isn't complete.
  const completeCurrentStep = (): Step | null => {
    if (step === 1) {
      const next = settingsStepRef.current?.complete();
      if (!next) return null;
      setSettings(next);
      return 2;
    }
    if (step === 2) {
      const next = squaresStepRef.current?.complete();
      if (!next) return null;
      finishSquares(next);
      return 3;
    }
    return null;
  };

  // Back or forward out of the builder. A popstate can't be cancelled: the
  // browser has already moved. So Next.js is kept from following it, and the
  // builder's entry goes on top of the one the browser moved to, which makes
  // that the entry one step back if the user does choose to leave.
  const handleLeave = React.useEffectEvent((event: PopStateEvent) => {
    const saved = entryRef.current;
    if (!saved || !hasLeft(saved) || !leaveGuard.isDirty()) return;
    event.stopImmediatePropagation();
    // The entry before this one is no longer the builder's, hence index 0. The
    // state carries Next.js's own keys, so its patched pushState stores it as is
    // rather than adding the other page's router state.
    historyIndexRef.current = 0;
    const entry: HistoryEntry = { mount: mountRef.current, index: 0, step };
    window.history.pushState({ ...saved.state, [HISTORY_KEY]: entry }, "", saved.url);
    entryRef.current = copyEntry(saved);
    // Discard takes the guard off first, so this popstate reaches Next.js.
    leaveGuard.confirmLeave(() => window.history.back());
  });

  const handlePopState = React.useEffectEvent((event: PopStateEvent) => {
    // Left with nothing to lose: the current entry is the other page's, so it
    // must not be claimed as a step.
    if (hasLeft(entryRef.current)) return;
    entryRef.current = copyEntry(entryRef.current);

    const entry = readHistoryEntry(event.state);
    const ours = entry?.mount === mountRef.current;
    // Entries left over from before a refresh are claimed for this load.
    const target = entry?.step ?? 1;
    const targetIndex = ours && entry ? entry.index : 0;

    if (target <= step) {
      // Leaving the squares step keeps what was typed, like its Back button.
      if (target < step && step === 2 && squaresStepRef.current) {
        setSquares(squaresStepRef.current.draft());
      }
      historyIndexRef.current = targetIndex;
      if (!ours) {
        writeEntry("replaceState", {
          mount: mountRef.current,
          index: targetIndex,
          step: target,
        });
      }
      setStep(target);
      return;
    }

    const reached = completeCurrentStep();
    const distance = historyIndexRef.current - targetIndex;
    if (reached === null && ours && distance !== 0) {
      // The current step isn't finished: undo the forward move.
      window.history.go(distance);
      return;
    }
    // Two entries can share an index once one has been put back after leaving.
    // go(0) would reload the page, so this one is claimed for the step shown.
    const shown = reached ?? step;
    historyIndexRef.current = targetIndex;
    if (!ours || shown !== target) {
      writeEntry("replaceState", {
        mount: mountRef.current,
        index: targetIndex,
        step: shown,
      });
    }
    setStep(shown);
  });

  React.useEffect(() => {
    const leaveListener = (event: PopStateEvent) => handleLeave(event);
    const listener = (event: PopStateEvent) => handlePopState(event);
    // Leaving has to be caught before Next.js reacts and unmounts the builder.
    const stopListening = onEarlyPopState(leaveListener);
    window.addEventListener("popstate", listener);
    return () => {
      stopListening();
      window.removeEventListener("popstate", listener);
    };
  }, []);

  // Each step fully unmounts the others (rather than hiding them), so every
  // step always remounts fresh from the latest lifted state (`settings`,
  // `squares`) when navigating — keep it that way, or a step's
  // defaultValues-seeded local state will go stale.
  if (step === 3) {
    return (
      <div key={step} className="[animation:slide-up-fade_200ms_ease-out]">
        <ReviewStep
          mode={mode}
          settings={settings}
          squares={positionedSquares}
          onBack={() => goBack(2)}
          onSave={(...card) => save(() => onSave(...card))}
          onSaveDraft={
            draftSaver ? () => saveDraft(settings, toSquareDrafts(positionedSquares)) : undefined
          }
          publishing={Boolean(draft)}
        />
      </div>
    );
  }

  if (step === 2) {
    return (
      <div key={step} className="[animation:slide-up-fade_200ms_ease-out]">
        <SquareEntryStep
          ref={squaresStepRef}
          settings={settings}
          defaultValues={squares}
          onValuesChange={(typed) => reportValues({ squares: typed })}
          onSaveDraft={draftSaver ? (next) => saveDraft(settings, next) : undefined}
          onComplete={(nextSquares) => {
            finishSquares(nextSquares);
            goForward(3);
          }}
          onBack={(nextSquares) => {
            setSquares(nextSquares);
            goBack(1);
          }}
        />
      </div>
    );
  }

  return (
    <div key={step} className="[animation:slide-up-fade_200ms_ease-out]">
      <CardSettingsStep
        ref={settingsStepRef}
        mode={mode}
        defaultValues={settings}
        onValuesChange={(typed) => reportValues({ settings: typed })}
        onSaveDraft={draftSaver ? (next) => saveDraft(next, squares) : undefined}
        onComplete={(nextSettings) => {
          setSettings(nextSettings);
          goForward(2);
        }}
      />
    </div>
  );
}
