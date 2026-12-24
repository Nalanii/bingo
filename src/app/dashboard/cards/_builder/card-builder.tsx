"use client";

import * as React from "react";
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
    const timer = window.setTimeout(() => {
      historyIndexRef.current = 0;
      writeHistoryEntry("replaceState", { mount: mountRef.current, index: 0, step: initialStep });
    });
    return () => window.clearTimeout(timer);
  }, [initialStep]);

  const goForward = (next: Step) => {
    historyIndexRef.current += 1;
    writeHistoryEntry("pushState", {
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
    writeHistoryEntry("replaceState", { mount: mountRef.current, index: 0, step: previous });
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

  const handlePopState = React.useEffectEvent((event: PopStateEvent) => {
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
        writeHistoryEntry("replaceState", {
          mount: mountRef.current,
          index: targetIndex,
          step: target,
        });
      }
      setStep(target);
      return;
    }

    const reached = completeCurrentStep();
    if (reached === null && ours) {
      // The current step isn't finished: undo the forward move.
      window.history.go(historyIndexRef.current - targetIndex);
      return;
    }
    const shown = reached ?? step;
    historyIndexRef.current = targetIndex;
    if (!ours || shown !== target) {
      writeHistoryEntry("replaceState", {
        mount: mountRef.current,
        index: targetIndex,
        step: shown,
      });
    }
    setStep(shown);
  });

  React.useEffect(() => {
    const listener = (event: PopStateEvent) => handlePopState(event);
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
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
          onSave={onSave}
          onSaveDraft={
            draftSaver ? () => draftSaver(settings, toSquareDrafts(positionedSquares)) : undefined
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
          onSaveDraft={draftSaver ? (next) => draftSaver(settings, next) : undefined}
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
        onSaveDraft={draftSaver ? (next) => draftSaver(next, squares) : undefined}
        onComplete={(nextSettings) => {
          setSettings(nextSettings);
          goForward(2);
        }}
      />
    </div>
  );
}
