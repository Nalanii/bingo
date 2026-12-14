"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { DELETE_CONFIRMATION_WORD } from "@/lib/account-deletion";
import { isRecentSignIn } from "@/lib/recent-sign-in";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useExitAnimation } from "@/lib/use-exit-animation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteAccountAction, type DeleteAccountResult } from "./account-actions";

const GENERIC_ERROR = "Something went wrong. Try again.";
const SIGN_IN_AGAIN_URL = `/sign-in?next=${encodeURIComponent("/dashboard/profile")}`;

type Mode = "confirm" | "reauth";

/** "3 cards", or "All your cards" when the count couldn't be loaded. */
function countOf(count: number | null, singular: string, pluralForm: string) {
  if (count === null) return `All your ${pluralForm}`;
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Asks the user to confirm deleting their account by typing
 * `DELETE_CONFIRMATION_WORD`, then deletes it. On success the action redirects
 * to the home page (which signs the client SDK out), so the dialog just stays
 * pending. A stale sign-in (at open, or as reported by the action) switches to
 * a "sign in again" step instead, since the server only deletes accounts after
 * a recent sign-in.
 */
export function DeleteAccountDialog({
  cardCount,
  friendCount,
  signedInAt,
  clockOffsetMs = 0,
  onClose,
  deleteAccount = deleteAccountAction,
}: {
  /** How many cards would go, or null if the count couldn't be loaded. */
  cardCount: number | null;
  /** How many friendships would go, or null if the count couldn't be loaded. */
  friendCount: number | null;
  /** When the user last signed in, in seconds since the epoch (server clock). */
  signedInAt: number;
  /** How far this device's clock runs ahead of the server's, in ms. */
  clockOffsetMs?: number;
  onClose: () => void;
  deleteAccount?: (confirmation: string) => Promise<DeleteAccountResult>;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const headingId = useId();
  const descriptionId = useId();
  const inputId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const signInButtonRef = useRef<HTMLButtonElement>(null);
  // Set when the action asks for a fresh sign-in: the focused delete button is
  // about to unmount, so focus moves to "Sign in again" instead of the page.
  const focusSignInRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Set when a delete attempt fails: the submit button was disabled while
  // pending (dropping focus), so focus goes back to the input for a retry.
  const focusInputRef = useRef(false);

  // Checked once, when the dialog opens, against the server's clock so a device
  // clock that runs fast doesn't lock the user out; the server re-checks on delete.
  const [mode, setMode] = useState<Mode>(() =>
    isRecentSignIn(signedInAt, Date.now() - clockOffsetMs) ? "confirm" : "reauth",
  );
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { state, requestClose } = useExitAnimation();
  const close = () => {
    if (pending) return;
    requestClose(onClose);
  };
  useDialogA11y(dialogRef, close);

  useEffect(() => {
    if (mode !== "reauth" || !focusSignInRef.current) return;
    focusSignInRef.current = false;
    signInButtonRef.current?.focus();
  }, [mode]);

  useEffect(() => {
    if (pending || !focusInputRef.current) return;
    focusInputRef.current = false;
    inputRef.current?.focus();
    // error is a dependency too: a fast failure can land in the same render
    // as the pending state it started, leaving pending unchanged.
  }, [pending, error]);

  const confirmed = value.trim() === DELETE_CONFIRMATION_WORD;

  function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !confirmed) return;

    setError(null);
    setPending(true);
    const confirmation = value.trim();
    // A transition, so an error rethrown from it reaches the nearest error
    // boundary — that's how Next's RedirectBoundary picks up the redirect.
    startTransition(async () => {
      let result: DeleteAccountResult;
      try {
        result = await deleteAccount(confirmation);
      } catch (err) {
        // On success the action redirects, which rejects this call with Next's
        // redirect error: hand it back to Next and stay pending until the
        // navigation unmounts the dialog.
        unstable_rethrow(err);
        console.error("handleDelete: failed to delete account", err);
        focusInputRef.current = true;
        setError(GENERIC_ERROR);
        setPending(false);
        return;
      }

      setPending(false);
      if (result.needsReauth) {
        focusSignInRef.current = true;
        setMode("reauth");
      } else {
        focusInputRef.current = true;
        setError(result.error);
      }
    });
  }

  async function handleSignInAgain() {
    setPending(true);
    const results = await Promise.allSettled([
      signOut(auth),
      fetch("/api/auth/session", { method: "DELETE" }),
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("Sign out failed", result.reason);
      }
    }
    router.push(SIGN_IN_AGAIN_URL);
  }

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
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={descriptionId}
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
        {mode === "confirm" ? (
          <form onSubmit={handleDelete} className="flex flex-col gap-4" noValidate>
            <h2 id={headingId} className="font-display text-2xl font-bold">
              Delete your account? <span aria-hidden="true">😱</span>
            </h2>
            <div id={descriptionId} className="flex flex-col gap-3 text-sm">
              <p>Everything goes, for good:</p>
              <ul className="marker:text-destructive flex list-disc flex-col gap-1 pl-5">
                <li>
                  {countOf(cardCount, "card", "cards")}, with all their completions, notes and
                  photos
                </li>
                <li>
                  {countOf(friendCount, "friendship", "friendships")} — you&apos;ll vanish from your
                  friends&apos; lists
                </li>
                <li>Your profile: name, picture and friend code</li>
              </ul>
              <p className="font-bold">This can&apos;t be undone.</p>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={inputId} className="text-sm font-semibold">
                Type{" "}
                <strong className="bg-muted rounded-[var(--radius-sm)] px-1.5 py-0.5 font-mono text-xs tracking-wider">
                  {DELETE_CONFIRMATION_WORD}
                </strong>{" "}
                to confirm
              </label>
              <Input
                ref={inputRef}
                id={inputId}
                value={value}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                readOnly={pending}
                className="font-mono read-only:opacity-70"
                onChange={(event) => {
                  setValue(event.target.value);
                  if (error) setError(null);
                }}
              />
            </div>

            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={close}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                className="w-full sm:w-auto"
                loading={pending}
                disabled={!confirmed}
              >
                {pending ? "Deleting…" : "Delete my account"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <h2 id={headingId} className="font-display text-2xl font-bold">
              Sign in again first <span aria-hidden="true">🔐</span>
            </h2>
            <p id={descriptionId} className="text-sm">
              For your safety, we need a fresh sign-in before deleting your account. Sign in again
              and you&apos;ll come right back here.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={close}
              >
                Cancel
              </Button>
              <Button
                ref={signInButtonRef}
                type="button"
                className="w-full sm:w-auto"
                loading={pending}
                onClick={() => void handleSignInAgain()}
              >
                {pending ? "Signing out…" : "Sign in again"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
