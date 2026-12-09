"use client";

import * as React from "react";
import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFriendCode, friendInvitePath } from "@/lib/friends/code";

/** How long a "Copied!" confirmation stays up before the buttons reset. */
const FEEDBACK_MS = 2500;

/**
 * Shows the user's friend code with two ways to pass it on: share an invite
 * link (the native share sheet where there is one, otherwise the clipboard)
 * or copy the bare code to read out or paste anywhere.
 */
export function FriendCodeShare({ code }: { code: string }) {
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  function flash(message: string) {
    setFeedback(message);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setFeedback(null), FEEDBACK_MS);
  }

  async function copy(text: string, success: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash(success);
    } catch (error) {
      console.error("FriendCodeShare: clipboard write failed", error);
      flash("Couldn't copy — try selecting it instead.");
    }
  }

  async function shareLink() {
    const url = `${window.location.origin}${friendInvitePath(code)}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Be my Bingoal friend!",
          text: "Add me on Bingoal so we can peek at each other's bingo cards.",
          url,
        });
        return;
      } catch (error) {
        // Closing the share sheet isn't a failure worth reporting.
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("FriendCodeShare: share failed, falling back to copy", error);
      }
    }
    await copy(url, "Invite link copied!");
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Buttons sit right of the code when there's room, and wrap under it when there isn't. */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="font-display text-primary-on-surface text-3xl font-bold tracking-[0.2em] sm:text-4xl">
          <span className="sr-only">Your friend code: </span>
          {formatFriendCode(code)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={shareLink}>
            <Share2 aria-hidden="true" className="size-4" />
            Share invite link
          </Button>
          <Button type="button" variant="outline" onClick={() => copy(code, "Code copied!")}>
            <Copy aria-hidden="true" className="size-4" />
            Copy code
          </Button>
        </div>
      </div>
      <p aria-live="polite" className="text-success-on-surface min-h-5 text-sm font-semibold">
        {feedback}
      </p>
    </div>
  );
}
