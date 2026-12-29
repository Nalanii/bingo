"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import type { CardInvite } from "@/lib/firestore/card-sharing";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { acceptCardInvite, declineCardInvite } from "./invite-actions";

const ACCEPT_ERROR = "Something went wrong adding this card. Try again.";
const DECLINE_ERROR = "Something went wrong declining the invitation. Try again.";

const FOCUS_RING =
  "focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";

interface Failure {
  cardId: string;
  message: string;
}

/**
 * Cards friends have offered to share, each to be added or turned down. Rendered
 * even with no invitations, so the outcome can still be announced after the
 * last one goes.
 */
export function CardInvites({ invites }: { invites: CardInvite[] }) {
  // Held by object, not card id: a card shared again arrives as a new invitation.
  const [declined, setDeclined] = useState<ReadonlySet<CardInvite>>(new Set());
  const [lastDeclined, setLastDeclined] = useState<CardInvite | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const orphanRef = useRef<HTMLParagraphElement>(null);

  const visible = invites.filter((invite) => !declined.has(invite));
  // An error whose tile has gone (the invitation no longer exists) shows up here.
  const orphan =
    failure && !visible.some((invite) => invite.cardId === failure.cardId) ? failure : null;

  // Both of these replace a focused button that has just gone away.
  useEffect(() => {
    if (lastDeclined) statusRef.current?.focus();
  }, [lastDeclined]);

  useEffect(() => {
    if (orphan) orphanRef.current?.focus();
  }, [orphan]);

  function clearOutcome() {
    setLastDeclined(null);
    setFailure(null);
  }

  function handleDeclined(invite: CardInvite) {
    setDeclined((current) => new Set(current).add(invite));
    setLastDeclined(invite);
  }

  if (visible.length === 0 && !lastDeclined && !orphan) return null;

  return (
    <div className="flex flex-col gap-4">
      {lastDeclined ? (
        <p
          ref={statusRef}
          role="status"
          tabIndex={-1}
          className={`bg-muted rounded-[var(--radius-sm)] px-4 py-3 text-sm font-semibold wrap-anywhere ${FOCUS_RING}`}
        >
          Invitation to {lastDeclined.cardName} declined.
        </p>
      ) : null}

      {orphan ? (
        <p
          ref={orphanRef}
          role="alert"
          tabIndex={-1}
          className={`text-destructive rounded-[var(--radius-sm)] text-sm font-semibold ${FOCUS_RING}`}
        >
          {orphan.message}
        </p>
      ) : null}

      {visible.length > 0 ? (
        <section aria-labelledby="invitations-heading" className="flex flex-col gap-4">
          <h2 id="invitations-heading" className="font-display text-2xl font-bold">
            Invitations <span aria-hidden="true">💌</span>
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((invite) => (
              <li key={invite.cardId} className="min-w-0">
                <InviteTile
                  invite={invite}
                  error={failure?.cardId === invite.cardId ? failure.message : null}
                  onStart={clearOutcome}
                  onError={(message) => setFailure({ cardId: invite.cardId, message })}
                  onDeclined={() => handleDeclined(invite)}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function InviteTile({
  invite,
  error,
  onStart,
  onError,
  onDeclined,
}: {
  invite: CardInvite;
  error: string | null;
  onStart: () => void;
  onError: (message: string) => void;
  onDeclined: () => void;
}) {
  const [, startTransition] = useTransition();
  const [pending, setPending] = useState<"accept" | "decline" | null>(null);
  const { cardId, cardName, gridSize, sender } = invite;

  function handle(choice: "accept" | "decline") {
    if (pending) return;
    onStart();
    setPending(choice);
    // A transition, so the accept redirect rethrown from it reaches Next's
    // RedirectBoundary.
    startTransition(async () => {
      try {
        const result = await (choice === "accept"
          ? acceptCardInvite(cardId)
          : declineCardInvite(cardId));
        // Accepting only returns when it failed; success is a redirect.
        if (result && !result.ok) {
          onError(result.error);
        } else if (choice === "decline") {
          onDeclined();
        }
      } catch (err) {
        unstable_rethrow(err);
        console.error(`CardInvites: failed to ${choice} invitation`, err);
        onError(choice === "accept" ? ACCEPT_ERROR : DECLINE_ERROR);
      }
      setPending(null);
    });
  }

  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col gap-4 py-6">
        <div className="flex items-center gap-3">
          <FriendAvatar displayName={sender.displayName} avatarUrl={sender.avatarUrl} />
          <p className="text-muted-foreground min-w-0 text-sm wrap-anywhere">
            <span className="text-foreground font-semibold">{friendName(sender)}</span> shared a
            card
          </p>
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <h3 className="font-display text-xl font-bold tracking-tight wrap-anywhere">
            {cardName}
          </h3>
          <p className="text-muted-foreground text-sm">
            {gridSize}×{gridSize}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            className="w-full"
            aria-label={`Add to my cards: ${cardName}`}
            loading={pending === "accept"}
            disabled={pending !== null}
            focusableWhenDisabled={pending !== null}
            onClick={() => handle("accept")}
          >
            Add to my cards
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            aria-label={`No thanks: ${cardName}`}
            loading={pending === "decline"}
            disabled={pending !== null}
            focusableWhenDisabled={pending !== null}
            onClick={() => handle("decline")}
          >
            No thanks
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Shown after accepting a card that can no longer be copied. The invitation and
 * its focused button are gone by then, so this takes focus on mount.
 */
export function InviteGoneNotice({ className }: { className: string }) {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <p ref={ref} role="status" tabIndex={-1} className={`${className} ${FOCUS_RING}`}>
      That card isn&apos;t available any more. <span aria-hidden="true">💨</span>
    </p>
  );
}
