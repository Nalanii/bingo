"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { UnarchiveCardResult } from "./actions";

/**
 * Makes an archived card playable again; no confirmation, since it's easy to
 * redo. On success it reloads the page with `?unarchived=1` so the page shows a
 * status line that outlives this button (which goes away with the banner).
 */
export function UnarchiveCardButton({
  onUnarchive,
}: {
  onUnarchive: () => Promise<UnarchiveCardResult>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const handleUnarchive = () => {
    setError(null);
    startTransition(async () => {
      const result = await onUnarchive();
      if (result.ok) {
        router.replace(`${pathname}?unarchived=1`, { scroll: false });
      } else {
        setError(result.error);
      }
    });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        size="md"
        loading={isPending}
        focusableWhenDisabled
        onClick={handleUnarchive}
      >
        {isPending ? "Unarchiving…" : "Unarchive"}
      </Button>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
