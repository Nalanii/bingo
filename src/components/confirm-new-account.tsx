"use client";

import { useEffect, useId, useRef, useState } from "react";
import { signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { establishServerSession } from "@/lib/firebase/session-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const CREATE_FAILED_MESSAGE = "We couldn't create your account. Please try again.";

/**
 * Shown after a Firebase sign-in (Google or email link) when the server says
 * there's no Bingoal account for that user yet. Nothing has been created on
 * our side at this point: no profile doc and no session cookie.
 *
 * - **Create my account** asks the session route again with
 *   `createAccount: true`, then hands over to `onCreated` to navigate.
 * - **Cancel** deletes the Firebase Auth user that the sign-in just made (it's
 *   fresh, so `user.delete()` is allowed), signs the client SDK out, then hands
 *   over to `onCancelled`. Failures there are logged, never shown: the user
 *   still gets back to sign-in, and with no profile they'd be asked again.
 *
 * Focus moves to the prompt when it appears so screen readers announce its
 * heading and message, and keyboard users can tab straight to the choices.
 */
export function ConfirmNewAccount({
  user,
  email,
  onCreated,
  onCancelled,
  className,
}: {
  user: User;
  /** The email the new account would be for, as the server read it. */
  email: string | null;
  onCreated: () => void;
  onCancelled: () => void;
  className?: string;
}) {
  const [busy, setBusy] = useState<"creating" | "cancelling" | null>(null);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const messageId = useId();
  const shownEmail = email ?? user.email;

  useEffect(() => {
    containerRef.current?.focus();
  }, []);

  async function create() {
    setBusy("creating");
    setFailed(false);
    try {
      const result = await establishServerSession(user, { createAccount: true });
      if (result.status !== "signedIn") throw new Error("The account was not created");
    } catch (error) {
      console.error("Creating the account failed", error);
      setFailed(true);
      setBusy(null);
      return;
    }
    // Stay busy while the caller navigates away, so the buttons can't be pressed twice.
    onCreated();
  }

  async function cancel() {
    setBusy("cancelling");
    setFailed(false);
    try {
      await user.delete();
    } catch (error) {
      console.error("Removing the unconfirmed sign-in failed", error);
    }
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Signing out after cancelling failed", error);
    }
    onCancelled();
  }

  return (
    <div
      ref={containerRef}
      role="alertdialog"
      aria-labelledby={headingId}
      aria-describedby={messageId}
      tabIndex={-1}
      className={cn(
        "border-secondary bg-card text-card-foreground flex w-full flex-col gap-4 rounded-[var(--radius-lg)] border-2 p-5 text-center shadow-[0_4px_0_0_rgba(0,0,0,0.15)] outline-none",
        className,
      )}
    >
      <h2 id={headingId} className="font-display text-2xl font-bold tracking-tight">
        New here? <span aria-hidden="true">👋</span>
      </h2>
      <p id={messageId} className="text-sm">
        {shownEmail ? (
          <>
            There&apos;s no Bingoal account for <strong className="break-all">{shownEmail}</strong>{" "}
            yet.
          </>
        ) : (
          <>There&apos;s no Bingoal account for this sign-in yet.</>
        )}{" "}
        Want us to create a new one? If you meant a different account, cancel and try again.
      </p>
      {failed ? (
        <p role="alert" className="text-destructive text-sm">
          {CREATE_FAILED_MESSAGE}
        </p>
      ) : null}
      <div className="flex flex-col gap-3">
        <Button
          size="lg"
          className="w-full"
          loading={busy === "creating"}
          disabled={busy !== null}
          onClick={create}
        >
          {busy === "creating" ? "Creating your account…" : "Create my account"}
        </Button>
        <Button
          variant="outline"
          size="lg"
          // The long label wraps on narrow phones instead of overflowing the card.
          className="h-auto min-h-14 w-full px-6 py-3 whitespace-normal"
          loading={busy === "cancelling"}
          disabled={busy !== null}
          onClick={cancel}
        >
          Cancel, use a different account
        </Button>
      </div>
    </div>
  );
}
