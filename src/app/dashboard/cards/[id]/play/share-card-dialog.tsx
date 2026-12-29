"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import type { PublicProfile } from "@/lib/firestore/friends";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useExitAnimation } from "@/lib/use-exit-animation";
import { cn } from "@/lib/utils";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  loadShareFriends,
  shareCardCopy,
  type ShareCardCopyResult,
  type ShareFriendsResult,
} from "./share-actions";

const LOAD_ERROR = "Something went wrong loading your friends. Try again.";
const SHARE_ERROR = "Something went wrong sharing your card. Try again.";

type Friends =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; friends: PublicProfile[] };

/** What friends will find blank, said before anything is sent. */
function hiddenNotice(count: number) {
  return count === 1
    ? "1 square is hidden from friends, so it will be blank. Your friends get a draft to fill in."
    : `${count} squares are hidden from friends, so they will be blank. Your friends get a draft to fill in.`;
}

/** The one line that tells everyone how loading went; errors have their own alert. */
function friendsStatus(friends: Friends) {
  if (friends.status === "loading") return "Loading your friends…";
  if (friends.status === "error") return "";
  const count = friends.friends.length;
  if (count === 0) return "No friends here yet. Add some, then share the fun!";
  return `${count} ${count === 1 ? "friend" : "friends"} to pick from`;
}

async function fetchFriends(): Promise<ShareFriendsResult> {
  try {
    return await loadShareFriends();
  } catch (err) {
    console.error("ShareCardDialog: failed to load friends", err);
    return { ok: false, error: LOAD_ERROR };
  }
}

/**
 * Lets the owner pick friends to send a copy of a card to. Friends are loaded
 * when the dialog opens, so just playing a card costs no extra reads.
 */
export function ShareCardDialog({
  cardId,
  hiddenSquareCount,
  onClose,
}: {
  cardId: string;
  hiddenSquareCount: number;
  onClose: () => void;
}) {
  const [, startTransition] = useTransition();
  const headingId = useId();
  const noticeId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  // Set when sending fails, so focus returns to the send button for a retry.
  const focusSendRef = useRef(false);

  const [friends, setFriends] = useState<Friends>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);

  const { state, requestClose } = useExitAnimation();
  const close = () => {
    if (pending) return;
    requestClose(onClose);
  };
  useDialogA11y(dialogRef, close);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await fetchFriends();
      if (cancelled) return;
      setFriends(
        result.ok
          ? { status: "ready", friends: result.friends }
          : { status: "error", error: result.error },
      );
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if (sentCount > 0) confirmationRef.current?.focus();
  }, [sentCount]);

  useEffect(() => {
    if (pending) return;
    if (focusSendRef.current) {
      focusSendRef.current = false;
      sendRef.current?.focus();
    }
    // A reload can remove the focused friend, or remove or disable the send
    // button. Cancel is always there to take over.
    const active = document.activeElement;
    if (!dialogRef.current?.contains(active) || active?.matches(":disabled")) {
      cancelRef.current?.focus();
    }
    // error is a dependency too: a fast failure can land in the same render
    // as the pending state it started, leaving pending unchanged.
  }, [pending, error, friends]);

  function retry() {
    // "Try again" is about to unmount, so hand focus to a button that stays.
    cancelRef.current?.focus();
    setFriends({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  /**
   * A refusal can mean a friend was removed since the list loaded, so fetch it
   * again, leaving the current one up meanwhile and if this fails.
   */
  async function refreshFriends() {
    const result = await fetchFriends();
    if (!result.ok) return;
    setFriends({ status: "ready", friends: result.friends });
    setPicked((current) =>
      current.filter((uid) => result.friends.some((friend) => friend.uid === uid)),
    );
  }

  function toggle(uid: string) {
    if (pending) return;
    setError(null);
    setPicked((current) =>
      current.includes(uid) ? current.filter((other) => other !== uid) : [...current, uid],
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || picked.length === 0) return;

    setError(null);
    setPending(true);
    startTransition(async () => {
      let result: ShareCardCopyResult;
      try {
        result = await shareCardCopy(cardId, picked);
        if (!result.ok) void refreshFriends();
      } catch (err) {
        console.error("ShareCardDialog: failed to share card", err);
        result = { ok: false, error: SHARE_ERROR };
      }

      setPending(false);
      if (result.ok) {
        setSentCount(picked.length);
      } else {
        focusSendRef.current = true;
        setError(result.error);
      }
    });
  }

  const list = friends.status === "ready" ? friends.friends : [];
  const hasFriends = list.length > 0;

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center bg-black/50",
        state === "open"
          ? "[animation:fade-in_150ms_ease-out]"
          : "[animation:fade-out_150ms_ease-in_forwards]",
      )}
      onClick={close}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        data-state={state}
        className={cn(
          "border-border bg-card text-card-foreground mx-4 flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col gap-4 overflow-y-auto overscroll-contain rounded-[var(--radius-md)] border-2 p-5 focus-visible:outline-none sm:p-6",
          state === "open"
            ? "[animation:pop-in_150ms_ease-out]"
            : "[animation:pop-out_150ms_ease-in_forwards]",
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={headingId} className="font-display text-2xl font-bold">
          Share a copy <span aria-hidden="true">💌</span>
        </h2>

        {sentCount > 0 ? (
          <>
            <div
              ref={confirmationRef}
              tabIndex={-1}
              className="focus-visible:ring-ring rounded-[var(--radius-sm)] text-sm focus-visible:ring-2 focus-visible:outline-none"
            >
              <p className="font-bold">
                {sentCount === 1 ? "Invitation sent!" : "Invitations sent!"}{" "}
                <span aria-hidden="true">🎉</span>
              </p>
              <p>Your card is waiting on their dashboard.</p>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-end">
              <Button type="button" className="w-full sm:w-auto" onClick={close}>
                Done
              </Button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {/* Stays mounted so each change of text is announced. */}
            <p
              role="status"
              className={cn(
                "text-sm empty:sr-only",
                friends.status === "ready" && !hasFriends ? "text-center" : "text-muted-foreground",
              )}
            >
              {friendsStatus(friends)}
            </p>

            {friends.status === "loading" ? null : friends.status === "error" ? (
              <div className="flex flex-col items-start gap-2">
                <p role="alert" className="text-destructive text-sm">
                  {friends.error}
                </p>
                <Button type="button" variant="outline" onClick={retry}>
                  Try again
                </Button>
              </div>
            ) : !hasFriends ? (
              <Link
                href="/dashboard/friends"
                className={buttonVariants({ className: "self-center" })}
              >
                Find friends
              </Link>
            ) : (
              <>
                <p className="text-sm">
                  Each friend gets their own shuffled copy of this card to play.
                </p>
                <fieldset className="flex min-w-0 flex-col gap-1">
                  <legend className="mb-2 text-sm font-semibold">Who gets a copy?</legend>
                  {list.map((friend) => (
                    <label
                      key={friend.uid}
                      className="hover:bg-muted flex min-h-11 cursor-pointer items-center gap-3 rounded-[var(--radius-sm)] px-2 py-1"
                    >
                      <input
                        type="checkbox"
                        checked={picked.includes(friend.uid)}
                        aria-disabled={pending || undefined}
                        onChange={() => toggle(friend.uid)}
                        className="accent-primary focus-visible:ring-ring size-5 shrink-0 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                      />
                      <FriendAvatar
                        displayName={friend.displayName}
                        avatarUrl={friend.avatarUrl}
                        className="size-8"
                      />
                      <span className="min-w-0 text-sm font-medium wrap-anywhere">
                        {friendName(friend)}
                      </span>
                    </label>
                  ))}
                </fieldset>
                {hiddenSquareCount > 0 ? (
                  <p
                    id={noticeId}
                    className="bg-muted border-border rounded-[var(--radius-sm)] border-2 border-dashed px-3 py-2 text-sm font-medium"
                  >
                    {hiddenNotice(hiddenSquareCount)}
                  </p>
                ) : null}
              </>
            )}

            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                ref={cancelRef}
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                focusableWhenDisabled={pending}
                onClick={close}
              >
                Cancel
              </Button>
              {hasFriends ? (
                <Button
                  ref={sendRef}
                  type="submit"
                  className="w-full sm:w-auto"
                  loading={pending}
                  disabled={picked.length === 0}
                  focusableWhenDisabled={pending}
                  aria-describedby={hiddenSquareCount > 0 ? noticeId : undefined}
                >
                  {pending
                    ? "Sending…"
                    : picked.length > 1
                      ? "Send invitations"
                      : "Send invitation"}
                </Button>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
