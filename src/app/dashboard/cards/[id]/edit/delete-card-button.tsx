"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import type { SaveCardResult } from "../../_builder/types";

export function DeleteCardButton({
  onDelete,
}: {
  onDelete: () => Promise<SaveCardResult>;
}) {
  const [confirming, setConfirming] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const handleDelete = () => {
    setError(null);
    startTransition(async () => {
      const result = await onDelete();
      if (result && !result.ok) {
        setError(result.error);
      }
    });
  };

  if (!confirming) {
    return (
      <Button
        type="button"
        variant="outline"
        className="self-start border-destructive text-destructive transition-[color,background-color,transform] hover:-translate-y-0.5 hover:border-destructive hover:bg-destructive hover:text-destructive-foreground"
        onClick={() => setConfirming(true)}
      >
        Delete card
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-muted-foreground">
        Delete this card for good? This can&rsquo;t be undone.
      </p>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="destructive"
          loading={isPending}
          onClick={handleDelete}
        >
          {isPending ? "Deleting…" : "Yes, delete it"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={isPending}
          onClick={() => setConfirming(false)}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
