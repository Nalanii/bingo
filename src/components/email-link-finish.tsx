"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { isSignInWithEmailLink, signInWithEmailLink, type User } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { establishServerSession } from "@/lib/firebase/session-client";
import {
  EMAIL_FOR_SIGN_IN_KEY,
  INVALID_EMAIL_MESSAGE,
  isPlausibleEmail,
  normalizeEmail,
  readNextFromFinishUrl,
} from "@/lib/email-link";
import { signInPathFor } from "@/lib/redirect";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmailField } from "@/components/email-field";
import { ConfirmNewAccount } from "@/components/confirm-new-account";

const INVALID_LINK_MESSAGE = "This sign-in link is invalid or has already been used.";
const EXPIRED_LINK_MESSAGE = "This sign-in link has expired or was already used.";
const MISMATCH_MESSAGE = "That email doesn't match the link.";
const FAILED_MESSAGE = "We couldn't finish signing you in. Please try again.";

type State =
  | { kind: "checking" }
  // `confirm` marks a retry after a mismatch, so the prompt no longer assumes a device switch.
  | { kind: "needEmail"; error?: string; confirm?: boolean }
  | { kind: "signingIn" }
  // Firebase accepted the link but there's no Bingoal account yet: ask before making one.
  | { kind: "confirmNewAccount"; user: User; email: string | null }
  | { kind: "invalid"; message: string; newLinkHref: string }
  | { kind: "failed"; newLinkHref: string };

/** Sends the visitor back to sign-in, keeping a non-default destination from the link. */
function newLinkHrefFor(href: string): string {
  return signInPathFor(readNextFromFinishUrl(href));
}

function readStoredEmail(): string | null {
  try {
    return window.localStorage.getItem(EMAIL_FOR_SIGN_IN_KEY);
  } catch {
    return null;
  }
}

function clearStoredEmail() {
  try {
    window.localStorage.removeItem(EMAIL_FOR_SIGN_IN_KEY);
  } catch {
    // Non-fatal: a stale remembered email is harmless.
  }
}

/**
 * Completes an emailed-link sign-in: Firebase sign-in, then the server session,
 * then redirect. If the email has no Bingoal account yet, asks the user to
 * confirm (`ConfirmNewAccount`) before one is created.
 */
export function EmailLinkFinish() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "checking" });
  const [email, setEmail] = useState("");
  const startedRef = useRef(false);
  const emailRef = useRef<string | null>(null);
  const userRef = useRef<User | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusInput = useRef(false);

  async function signIn(address: string) {
    emailRef.current = address;
    setState({ kind: "signingIn" });
    try {
      // The link is single-use: once Firebase accepted it, a retry only redoes the session step.
      if (!userRef.current) {
        const result = await signInWithEmailLink(auth, address, window.location.href);
        userRef.current = result.user;
      }
      const session = await establishServerSession(userRef.current);
      if (session.status === "needsAccount") {
        setState({ kind: "confirmNewAccount", user: userRef.current, email: session.email });
        return;
      }
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === "auth/invalid-action-code" || code === "auth/expired-action-code") {
        setState({
          kind: "invalid",
          message: EXPIRED_LINK_MESSAGE,
          newLinkHref: newLinkHrefFor(window.location.href),
        });
        return;
      }
      if (code === "auth/invalid-email") {
        focusInput.current = true;
        setEmail(address);
        setState({ kind: "needEmail", error: MISMATCH_MESSAGE, confirm: true });
        return;
      }
      console.error("Completing email sign-in failed", error);
      setState({ kind: "failed", newLinkHref: newLinkHrefFor(window.location.href) });
      return;
    }
    finish();
  }

  function finish() {
    clearStoredEmail();
    router.replace(readNextFromFinishUrl(window.location.href));
    router.refresh();
  }

  function cancelNewAccount() {
    // The link is used up and its Auth user removed, so start over from sign-in.
    clearStoredEmail();
    router.replace(newLinkHrefFor(window.location.href));
  }

  function start() {
    if (userRef.current && emailRef.current) {
      void signIn(emailRef.current);
      return;
    }
    if (!isSignInWithEmailLink(auth, window.location.href)) {
      setState({
        kind: "invalid",
        message: INVALID_LINK_MESSAGE,
        newLinkHref: newLinkHrefFor(window.location.href),
      });
      return;
    }
    const stored = emailRef.current ?? readStoredEmail();
    if (!stored) {
      setState({ kind: "needEmail" });
      return;
    }
    void signIn(stored);
  }

  useEffect(() => {
    // Strict Mode runs effects twice; the one-time link must only be consumed once.
    if (startedRef.current) return;
    startedRef.current = true;
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state.kind === "needEmail" && focusInput.current) {
      focusInput.current = false;
      inputRef.current?.focus();
    }
  }, [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeEmail(email);
    if (!isPlausibleEmail(normalized)) {
      focusInput.current = true;
      setState({
        kind: "needEmail",
        error: INVALID_EMAIL_MESSAGE,
        confirm: state.kind === "needEmail" && state.confirm,
      });
      return;
    }
    void signIn(normalized);
  }

  const newLinkButton = (href: string) => (
    <Link href={href} className={buttonVariants({ size: "lg", className: "w-full" })}>
      Get a new link
    </Link>
  );

  const signingIn = state.kind === "checking" || state.kind === "signingIn";
  const needEmailError = state.kind === "needEmail" ? state.error : undefined;

  // The live region stays mounted so screen readers announce progress and results.
  // While empty it's taken out of the flex flow (`empty:absolute`) so it adds no gap.
  return (
    <div className="flex w-full flex-col gap-4">
      <div role="status" aria-live="polite" className="text-center text-sm empty:absolute">
        {signingIn ? (
          <p className="font-semibold">Signing you in…</p>
        ) : state.kind === "invalid" ? (
          <p>{state.message}</p>
        ) : null}
      </div>

      {state.kind === "invalid" ? newLinkButton(state.newLinkHref) : null}

      {state.kind === "confirmNewAccount" ? (
        <ConfirmNewAccount
          user={state.user}
          email={state.email}
          onCreated={finish}
          onCancelled={cancelNewAccount}
        />
      ) : null}

      {state.kind === "failed" ? (
        <>
          <p role="alert" className="text-destructive text-center text-sm">
            {FAILED_MESSAGE}
          </p>
          <Button size="lg" className="w-full" onClick={start}>
            Try again
          </Button>
          {newLinkButton(state.newLinkHref)}
        </>
      ) : null}

      {state.kind === "needEmail" ? (
        <form onSubmit={onSubmit} noValidate className="flex w-full flex-col gap-3">
          <p className="text-center text-sm">
            {state.confirm
              ? "Confirm the email address this link was sent to."
              : "Looks like you opened this link on a different device. Confirm your email to finish signing in."}
          </p>
          <EmailField
            id="email-link-finish-email"
            errorId="email-link-finish-error"
            inputRef={inputRef}
            value={email}
            onChange={(value) => {
              setEmail(value);
              if (needEmailError) setState({ kind: "needEmail", confirm: state.confirm });
            }}
            error={needEmailError}
          />
          <Button type="submit" size="lg" className="w-full">
            Finish signing in
          </Button>
        </form>
      ) : null}
    </div>
  );
}
