"use client";

import * as React from "react";
import { Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useLeaveGuard } from "@/lib/use-unsaved-changes";
import type { SaveCardResult } from "../../_builder/types";

/** Archives the card (view only, reversible) after a confirm prompt. */
export function ArchiveCardButton({ onArchive }: { onArchive: () => Promise<SaveCardResult> }) {
  const [confirming, setConfirming] = React.useState(false);
  // Archiving leaves the page, so the prompt also covers unsaved card edits.
  const [losesEdits, setLosesEdits] = React.useState(false);
  const { isDirty } = useLeaveGuard();
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const handleArchive = () => {
    setConfirming(false);
    setError(null);
    startTransition(async () => {
      const result = await onArchive();
      if (result && !result.ok) {
        setError(result.error);
      }
    });
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        variant="outline"
        className="transition-[color,background-color,border-color,transform] hover:-translate-y-0.5"
        loading={isPending}
        // Keeps focus on the button (where the closing dialog returns it) while archiving.
        focusableWhenDisabled
        onClick={() => {
          setLosesEdits(isDirty());
          setConfirming(true);
        }}
      >
        {isPending ? null : <Archive aria-hidden="true" className="size-4" />}
        {isPending ? "Archiving…" : "Archive card"}
      </Button>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {confirming ? (
        <ConfirmDialog
          ariaLabel="Archive card"
          message={`Archive this card? It becomes view only. You can unarchive it anytime.${
            losesEdits ? " Your unsaved changes will be lost." : ""
          }`}
          confirmLabel="Yes, archive it"
          confirmTone="primary"
          onCancel={() => setConfirming(false)}
          onConfirm={handleArchive}
        />
      ) : null}
    </div>
  );
}
