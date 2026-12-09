"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { sendSignInLinkToEmail } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import {
  EMAIL_FOR_SIGN_IN_KEY,
  INVALID_EMAIL_MESSAGE,
  buildEmailLinkContinueUrl,
  isPlausibleEmail,
  normalizeEmail,
} from "@/lib/email-link";
import { Button } from "@/components/ui/button";
import { EmailField } from "@/components/email-field";
const SEND_FAILED_MESSAGE = "We couldn't send that link. Please try again in a moment.";

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string }
  | { kind: "invalid" }
  | { kind: "failed" };

/** Passwordless sign-in: asks Firebase to email a one-time sign-in link. */
export function EmailLinkSignInForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);
  const refocusInput = useRef(false);

  // The "Use a different email" button unmounts with the success state, so hand
  // focus to the input once the form is back.
  useEffect(() => {
    if (status.kind === "idle" && refocusInput.current) {
      refocusInput.current = false;
      inputRef.current?.focus();
    }
  }, [status.kind]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeEmail(email);
    if (!isPlausibleEmail(normalized)) {
      setStatus({ kind: "invalid" });
      inputRef.current?.focus();
      return;
    }

    setStatus({ kind: "sending" });
    try {
      // Read at submit time (not via useSearchParams) so no Suspense boundary is needed.
      const next = new URLSearchParams(window.location.search).get("next");
      await sendSignInLinkToEmail(auth, normalized, {
        url: buildEmailLinkContinueUrl(window.location.origin, next),
        handleCodeInApp: true,
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code === "auth/invalid-email") {
        setStatus({ kind: "invalid" });
        inputRef.current?.focus();
        return;
      }
      console.error("Sending email sign-in link failed", error);
      setStatus({ kind: "failed" });
      return;
    }

    try {
      window.localStorage.setItem(EMAIL_FOR_SIGN_IN_KEY, normalized);
    } catch {
      // The link is already on its way; the finish page asks for the email if it is missing.
      console.warn("Couldn't remember the email for sign-in; it will be asked for again.");
    }
    setStatus({ kind: "sent", email: normalized });
  }

  const sent = status.kind === "sent";
  const invalid = status.kind === "invalid";
  const sending = status.kind === "sending";

  // The live region stays mounted so screen readers announce the message when it appears.
  // While empty it's taken out of the flex flow (`empty:absolute`) so it adds no gap.
  return (
    <div className="flex w-full flex-col gap-3">
      <div role="status" aria-live="polite" className="text-center text-sm empty:absolute">
        {status.kind === "sent" ? (
          <p>
            Check your inbox! We sent a sign-in link to <strong>{status.email}</strong>. Open it on
            this device to hop right in. New here? We&apos;ll only create your account once you
            confirm.
          </p>
        ) : null}
      </div>

      {sent ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-center"
          onClick={() => {
            refocusInput.current = true;
            setStatus({ kind: "idle" });
          }}
        >
          Use a different email
        </Button>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex w-full flex-col gap-3">
          <div className="flex flex-col gap-3">
            <EmailField
              id="email-link-email"
              errorId="email-link-error"
              inputRef={inputRef}
              value={email}
              onChange={(value) => {
                setEmail(value);
                if (invalid) setStatus({ kind: "idle" });
              }}
              error={invalid ? INVALID_EMAIL_MESSAGE : null}
            />
            <Button type="submit" size="lg" loading={sending} className="w-full">
              {sending ? "Sending…" : "Email me a sign-in link"}
            </Button>
          </div>
          {status.kind === "failed" ? (
            <p role="alert" className="text-left text-sm text-destructive">
              {SEND_FAILED_MESSAGE}
            </p>
          ) : null}
        </form>
      )}
    </div>
  );
}
