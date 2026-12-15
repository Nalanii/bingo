"use client";

import * as React from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { SaveCardResult } from "./cards/_builder/types";

/**
 * Permanently deletes a draft card after a confirm prompt. The action
 * redirects to the dashboard on success, so only a failure needs handling here.
 */
export function DeleteDraftButton({
  draftName,
  onDelete,
}: {
  draftName: string;
  onDelete: () => Promise<SaveCardResult>;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function handleConfirm() {
    setConfirming(false);
    setError(null);
    startTransition(async () => {
      const result = await onDelete();
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        aria-label={`Delete ${draftName}`}
        disabled={isPending}
        onClick={() => setConfirming(true)}
        className="text-destructive hover:bg-destructive/10 focus-visible:ring-ring focus-visible:ring-offset-background inline-flex min-h-11 cursor-pointer items-center rounded-[var(--radius-sm)] px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50"
      >
        {isPending ? "Deleting…" : "Delete"}
      </button>
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {confirming && (
        <ConfirmDialog
          ariaLabel={`Delete ${draftName}?`}
          message="Delete this draft for good? This can't be undone."
          confirmLabel="Delete draft"
          onCancel={() => setConfirming(false)}
          onConfirm={handleConfirm}
        />
      )}
    </div>
  );
}
