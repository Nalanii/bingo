"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { removeFriend } from "./actions";

/** Unfriends someone (on both sides) after a confirm prompt. */
export function RemoveFriendButton({ friendUid, name }: { friendUid: string; name: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function handleConfirm() {
    setConfirming(false);
    setError(null);
    startTransition(async () => {
      const result = await removeFriend(friendUid);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        aria-label={`Remove ${name} as a friend`}
        disabled={isPending}
        onClick={() => setConfirming(true)}
        className="text-muted-foreground hover:text-destructive focus-visible:ring-ring -my-2 inline-flex min-h-11 items-center rounded-[var(--radius-sm)] px-2 text-xs hover:underline focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
      >
        {isPending ? "Removing…" : "Remove"}
      </button>
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      {confirming && (
        <ConfirmDialog
          ariaLabel={`Remove ${name}?`}
          message={
            <>
              Remove <strong>{name}</strong> as a friend? You&rsquo;ll both stop seeing each
              other&rsquo;s cards. You can always re-add them with their code.
            </>
          }
          confirmLabel="Remove friend"
          cancelLabel="Keep them"
          onCancel={() => setConfirming(false)}
          onConfirm={handleConfirm}
        />
      )}
    </div>
  );
}
