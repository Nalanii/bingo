"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BingoGridPreview } from "@/components/bingo-grid-preview";
import { freeSpacePosition } from "@/lib/cards/grid";
import type { PositionedSquareDraft } from "./positions";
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
}: {
  mode?: "create" | "edit";
  settings: CardSettings;
  squares: PositionedSquareDraft[];
  onBack: () => void;
  onSave: (settings: CardSettings, squares: PositionedSquareDraft[]) => Promise<SaveCardResult>;
}) {
  const [isPending, startTransition] = React.useTransition();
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
            }
          : { position: centerPosition, label: "Free space", isFreeSpace: true },
      ];

  // Sorted by position so RANDOM cards show their shuffled grid order, not
  // entry order.
  const orderedSquares = [...allSquares].sort((a, b) => a.position - b.position);

  const handleSave = () => {
    setError(null);
    startTransition(async () => {
      const result = await onSave(settings, squares);
      if (result && !result.ok) {
        setError(result.error);
      }
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {mode === "edit" ? "Review your changes" : "Review your card"}{" "}
          <span aria-hidden="true">🎉</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-muted-foreground">
          Card &ldquo;{settings.name}&rdquo; · {settings.gridSize}×{settings.gridSize} · Free space{" "}
          {isCustom ? "custom" : settings.hasFreeSpace ? "on" : "off"} ·{" "}
          {settings.layout === "RANDOM" ? "Random" : "Set"} order ·{" "}
          {settings.visibleToFriends ? "Visible to friends" : "Hidden from friends"}
        </p>
        <BingoGridPreview gridSize={settings.gridSize} squares={orderedSquares} />
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack} disabled={isPending} className="self-start">
            ← Back
          </Button>
          <Button onClick={handleSave} loading={isPending} className="self-end">
            {isPending ? "Saving…" : mode === "edit" ? "Save changes" : "Save card"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
