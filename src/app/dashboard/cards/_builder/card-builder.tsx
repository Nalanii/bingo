"use client";

import * as React from "react";
import { CardSettingsStep } from "./card-settings-step";
import { assignPositions, attachExistingPositions, type PositionedSquareDraft } from "./positions";
import { ReviewStep } from "./review-step";
import { SquareEntryStep } from "./square-entry-step";
import type { CardSettings, SaveCardResult, SquareDraft } from "./types";

const DEFAULT_SETTINGS: CardSettings = {
  name: "",
  gridSize: 5,
  hasFreeSpace: true,
  layout: "RANDOM",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

function toSquareDrafts(squares: PositionedSquareDraft[]): SquareDraft[] {
  return squares.map(({ label, kind, goal }) => ({ label, kind, goal }));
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
  draft?: { squares: SquareDraft[]; step: 1 | 2 | 3; positionedSquares?: PositionedSquareDraft[] };
}) {
  const draftSaver = mode === "create" ? onSaveDraft : undefined;
  const [step, setStep] = React.useState<1 | 2 | 3>(draft?.step ?? 1);
  const [settings, setSettings] = React.useState<CardSettings>(initialSettings ?? DEFAULT_SETTINGS);
  const [squares, setSquares] = React.useState<SquareDraft[]>(() =>
    initialSquares ? toSquareDrafts(initialSquares) : (draft?.squares ?? []),
  );
  const [positionedSquares, setPositionedSquares] = React.useState<PositionedSquareDraft[]>(
    draft?.positionedSquares ?? [],
  );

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
          onBack={() => setStep(2)}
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
          settings={settings}
          defaultValues={squares}
          onSaveDraft={draftSaver ? (next) => draftSaver(settings, next) : undefined}
          onComplete={(nextSquares) => {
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
            setPositionedSquares(
              layoutUnchanged && initialSquares
                ? attachExistingPositions(nextSquares, initialSquares)
                : assignPositions(nextSquares, settings),
            );
            setStep(3);
          }}
          onBack={(nextSquares) => {
            setSquares(nextSquares);
            setStep(1);
          }}
        />
      </div>
    );
  }

  return (
    <div key={step} className="[animation:slide-up-fade_200ms_ease-out]">
      <CardSettingsStep
        mode={mode}
        defaultValues={settings}
        onSaveDraft={draftSaver ? (next) => draftSaver(next, squares) : undefined}
        onComplete={(nextSettings) => {
          setSettings(nextSettings);
          setStep(2);
        }}
      />
    </div>
  );
}
