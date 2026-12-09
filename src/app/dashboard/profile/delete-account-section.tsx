"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { DeleteAccountDialog } from "./delete-account-dialog";

/** The profile page's way out: opens the delete-account confirmation. */
export function DeleteAccountSection({
  cardCount,
  friendCount,
  signedInAt,
  serverNow,
}: {
  /** How many cards would go, or null if the count couldn't be loaded. */
  cardCount: number | null;
  /** How many friendships would go, or null if the count couldn't be loaded. */
  friendCount: number | null;
  /** When the user last signed in, in seconds since the epoch (server clock). */
  signedInAt: number;
  /** The server's clock when it rendered the page, in ms since the epoch. */
  serverNow: number;
}) {
  const headingId = useId();
  const [open, setOpen] = useState(false);
  // How far this device's clock runs ahead of the server's, measured once on
  // mount (close to when the server rendered), so the dialog's sign-in check
  // isn't thrown off by a device clock that's wrong.
  const [clockOffsetMs] = useState(() => Date.now() - serverNow);

  return (
    <section
      aria-labelledby={headingId}
      className="border-border flex flex-col gap-3 border-t-2 pt-6 sm:flex-row sm:items-center sm:gap-6"
    >
      <div className="flex min-w-0 flex-col gap-3 sm:flex-1">
        <h2 id={headingId} className="font-display text-xl font-bold">
          Delete account
        </h2>
        <p className="text-muted-foreground text-sm">
          Done with Bingoal? You can delete your account and everything in it.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        className="border-destructive text-destructive hover:border-destructive hover:bg-destructive hover:text-destructive-foreground w-full shrink-0 transition-[color,background-color,transform] hover:-translate-y-0.5 sm:ml-auto sm:w-auto"
        onClick={() => setOpen(true)}
      >
        Delete account
      </Button>
      {open ? (
        <DeleteAccountDialog
          cardCount={cardCount}
          friendCount={friendCount}
          signedInAt={signedInAt}
          clockOffsetMs={clockOffsetMs}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </section>
  );
}
