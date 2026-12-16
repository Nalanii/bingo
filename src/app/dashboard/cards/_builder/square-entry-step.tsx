"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { squareCount } from "@/lib/cards/grid";
import {
  LABEL_MAX_LENGTH,
  type CardSettings,
  type SaveCardResult,
  type SquareDraft,
} from "./types";

const DEFAULT_GOAL = 2;

function seedSquares(settings: CardSettings, defaultValues: SquareDraft[]): SquareDraft[] {
  const count = squareCount(settings.gridSize, settings.hasFreeSpace);
  return Array.from({ length: count }, (_, index) => {
    const existing = defaultValues[index];
    return existing ? { ...existing } : { label: "", kind: "CHECK" as const, goal: 1 };
  });
}

export type SquareEntryStepHandle = {
  /** Checks the squares as Next does: returns them trimmed, or null after flagging the first empty one. */
  complete: () => SquareDraft[] | null;
  /** The squares as typed so far, as the Back button hands them over. */
  draft: () => SquareDraft[];
};

export function SquareEntryStep({
  settings,
  defaultValues,
  onComplete,
  onBack,
  onSaveDraft,
  ref,
}: {
  settings: CardSettings;
  defaultValues: SquareDraft[];
  onComplete: (squares: SquareDraft[]) => void;
  onBack: (squares: SquareDraft[]) => void;
  /** Provided in create mode only; shows a Save draft button. */
  onSaveDraft?: (squares: SquareDraft[]) => Promise<SaveCardResult>;
  /** Lets the builder keep or finish this step on browser back and forward. */
  ref?: React.Ref<SquareEntryStepHandle>;
}) {
  const [isPending, startTransition] = React.useTransition();
  const [draftError, setDraftError] = React.useState<string | null>(null);
  const [squares, setSquares] = React.useState<SquareDraft[]>(() =>
    seedSquares(settings, defaultValues),
  );
  const [errorIndex, setErrorIndex] = React.useState<number | null>(null);
  const labelRefs = React.useRef<Array<HTMLInputElement | null>>([]);

  const updateSquare = (index: number, patch: Partial<SquareDraft>) => {
    setSquares((prev) => prev.map((square, i) => (i === index ? { ...square, ...patch } : square)));
    if (errorIndex === index) setErrorIndex(null);
  };

  const handleKindChange = (index: number, value: string) => {
    if (value === "COUNTER") {
      updateSquare(index, { kind: "COUNTER", goal: DEFAULT_GOAL });
    } else {
      updateSquare(index, { kind: "CHECK", goal: 1 });
    }
  };

  const complete = (): SquareDraft[] | null => {
    const firstEmpty = squares.findIndex((square) => !square.label.trim());
    if (firstEmpty !== -1) {
      setErrorIndex(firstEmpty);
      labelRefs.current[firstEmpty]?.focus();
      return null;
    }
    return squares.map((square) => ({ ...square, label: square.label.trim() }));
  };

  const handleNext = () => {
    const next = complete();
    if (next) onComplete(next);
  };

  // Squares past the current grid's count (kept from a larger grid) ride along
  // on Back and Save draft so growing the grid again doesn't lose them.
  const withHiddenSquares = (visible: SquareDraft[]): SquareDraft[] => [
    ...visible,
    ...defaultValues.slice(squares.length),
  ];

  React.useImperativeHandle(ref, () => ({ complete, draft: () => withHiddenSquares(squares) }));

  const handleSaveDraft = () => {
    if (!onSaveDraft) return;
    setDraftError(null);
    startTransition(async () => {
      const result = await onSaveDraft(
        withHiddenSquares(
          squares.map((square) => ({
            label: square.label.trim(),
            kind: square.kind,
            goal: square.kind === "COUNTER" ? Math.max(2, square.goal || 2) : 1,
          })),
        ),
      );
      if (result && !result.ok) setDraftError(result.error);
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Fill in your squares <span aria-hidden="true">📝</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {squares.map((square, index) => (
          <div
            key={index}
            className="border-border flex [animation:slide-up-fade_200ms_ease-out_backwards] flex-col gap-2 border-b pb-4 last:border-b-0 last:pb-0"
            style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
          >
            <span className="text-sm font-semibold">Square {index + 1}</span>
            <Input
              ref={(el) => {
                labelRefs.current[index] = el;
              }}
              value={square.label}
              maxLength={LABEL_MAX_LENGTH}
              placeholder="Do something bingo-worthy"
              aria-label={`Square ${index + 1} label`}
              onChange={(event) => updateSquare(index, { label: event.target.value })}
            />
            {errorIndex === index ? (
              <p role="alert" className="text-destructive text-sm">
                Give this square a label
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-4">
              <SegmentedControl
                aria-label={`Square ${index + 1} type`}
                value={square.kind}
                onChange={(value) => handleKindChange(index, value)}
                options={[
                  { value: "CHECK", label: "Check" },
                  { value: "COUNTER", label: "Counter" },
                ]}
              />
              {square.kind === "COUNTER" ? (
                <Input
                  type="number"
                  min={2}
                  value={square.goal}
                  aria-label={`Square ${index + 1} goal`}
                  className="w-20"
                  onChange={(event) =>
                    updateSquare(index, {
                      goal: Number(event.target.value) || 0,
                    })
                  }
                  onBlur={(event) =>
                    updateSquare(index, {
                      goal: Math.max(2, Number(event.target.value) || 2),
                    })
                  }
                />
              ) : null}
            </div>
          </div>
        ))}

        {draftError ? (
          <p role="alert" className="text-destructive text-sm">
            {draftError}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="outline"
            onClick={() => onBack(withHiddenSquares(squares))}
            disabled={isPending}
          >
            ← Back
          </Button>
          <div className="flex flex-wrap gap-2">
            {onSaveDraft ? (
              <Button
                variant="outline"
                onClick={handleSaveDraft}
                loading={isPending}
                disabled={isPending}
              >
                {isPending ? "Saving…" : "Save draft"}
              </Button>
            ) : null}
            <Button onClick={handleNext} disabled={isPending}>
              Next
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
