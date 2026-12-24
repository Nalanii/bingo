"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BingoGridPreview } from "@/components/bingo-grid-preview";
import { freeSpacePosition } from "@/lib/cards/grid";
import type { PositionedSquareDraft } from "./positions";
import { scrollToCenter, StepNav } from "./step-nav";
import type { CardSettings, SaveCardResult } from "./types";

type ReviewSquare =
  | (PositionedSquareDraft & { isFreeSpace?: false; isCustomFreeSpace?: boolean })
  | { position: number; label: string; isFreeSpace: true };

export function ReviewStep({
  mode = "create",
  settings,
  squares,
  onBack,
  onSave,
  onSaveDraft,
  publishing = false,
}: {
  mode?: "create" | "edit";
  settings: CardSettings;
  squares: PositionedSquareDraft[];
  onBack: () => void;
  onSave: (settings: CardSettings, squares: PositionedSquareDraft[]) => Promise<SaveCardResult>;
  /** Provided in create mode only; shows a Save draft button. */
  onSaveDraft?: () => Promise<SaveCardResult>;
  /** True when the card being saved started as a draft ("Publish card"). */
  publishing?: boolean;
}) {
  const [isPending, startTransition] = React.useTransition();
  const [pendingAction, setPendingAction] = React.useState<"save" | "draft" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const isCustom = settings.hasFreeSpace && settings.customFreeSpaceLabel !== null;
  const centerPosition = freeSpacePosition(settings.gridSize);

  const allSquares: ReviewSquare[] = !settings.hasFreeSpace
    ? squares
    : [
        ...squares,
        settings.customFreeSpaceLabel !== null
          ? {
              position: centerPosition,
              label: settings.customFreeSpaceLabel,
              kind: "CHECK",
              goal: 1,
              isCustomFreeSpace: true,
              ...(settings.customFreeSpaceHiddenFromFriends && { hiddenFromFriends: true }),
            }
          : { position: centerPosition, label: "Free space", isFreeSpace: true },
      ];

  // Sorted by position so RANDOM cards show their shuffled grid order, not
  // entry order.
  const orderedSquares = [...allSquares].sort((a, b) => a.position - b.position);

  const run = (action: "save" | "draft", submit: () => Promise<SaveCardResult>) => {
    setError(null);
    setPendingAction(action);
    startTransition(async () => {
      try {
        const result = await submit();
        if (result && !result.ok) {
          setError(result.error);
        }
      } finally {
        setPendingAction(null);
      }
    });
  };

  const handleSave = () => run("save", () => onSave(settings, squares));
  const handleSaveDraft = () => {
    if (onSaveDraft) run("draft", onSaveDraft);
  };

  const saveLabel = mode === "edit" ? "Save changes" : publishing ? "Publish card" : "Save card";
  const savingLabel = publishing ? "Publishing…" : "Saving…";

  // The error lands near the bottom bar, so bring it into view even when the
  // save was started from the top one.
  const errorRef = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (error) scrollToCenter(errorRef.current);
  }, [error]);

  const renderNav = (position: "top" | "bottom") => (
    <StepNav step={3} position={position} onBack={onBack} backDisabled={isPending}>
      {onSaveDraft ? (
        <Button
          variant="outline"
          onClick={handleSaveDraft}
          loading={isPending && pendingAction === "draft"}
          disabled={isPending}
        >
          {isPending && pendingAction === "draft" ? "Saving…" : "Save draft"}
        </Button>
      ) : null}
      <Button
        onClick={handleSave}
        loading={isPending && pendingAction === "save"}
        disabled={isPending}
      >
        {isPending && pendingAction === "save" ? savingLabel : saveLabel}
      </Button>
    </StepNav>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {mode === "edit" ? "Review your changes" : "Review your card"}{" "}
          <span aria-hidden="true">🎉</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {renderNav("top")}
        <p className="text-muted-foreground">
          Card &ldquo;{settings.name}&rdquo; · {settings.gridSize}×{settings.gridSize} · Free space{" "}
          {isCustom ? "custom" : settings.hasFreeSpace ? "on" : "off"} ·{" "}
          {settings.layout === "RANDOM" ? "Random" : "Set"} order ·{" "}
          {settings.visibleToFriends ? "Visible to friends" : "Hidden from friends"}
        </p>
        <BingoGridPreview gridSize={settings.gridSize} squares={orderedSquares} />
        {error ? (
          <p ref={errorRef} role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {renderNav("bottom")}
      </CardContent>
    </Card>
  );
}
