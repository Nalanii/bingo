"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { ShareCardDialog } from "./share-card-dialog";

/** The play page's "share a copy" icon button, which opens the share dialog. */
export function ShareCardButton({
  cardId,
  cardName,
  hiddenSquareCount,
}: {
  cardId: string;
  cardName: string;
  hiddenSquareCount: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Tooltip label="Share a copy" className="shrink-0">
        <button
          type="button"
          aria-label={`Share a copy of ${cardName}`}
          aria-haspopup="dialog"
          onClick={(event) => {
            // Not every browser focuses a clicked button, and the dialog
            // returns focus to whatever had it when it opened.
            event.currentTarget.focus();
            setOpen(true);
          }}
          // The pseudo-element widens the tap target to 44px without growing the icon.
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring focus-visible:ring-offset-background relative inline-flex cursor-pointer rounded-[var(--radius-sm)] p-1 transition-colors after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <Share2 aria-hidden="true" className="size-5" />
        </button>
      </Tooltip>
      {open ? (
        <ShareCardDialog
          cardId={cardId}
          hiddenSquareCount={hiddenSquareCount}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
