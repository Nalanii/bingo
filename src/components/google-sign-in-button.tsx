"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithPopup, type User } from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase/client";
import { establishServerSession } from "@/lib/firebase/session-client";
import { safeRedirectPath, signInPathFor } from "@/lib/redirect";
import { Button } from "@/components/ui/button";
import { ConfirmNewAccount } from "@/components/confirm-new-account";

const COLLISION_MESSAGE =
  "You've signed in with an email link before — use the email option to get back in.";
const GENERIC_MESSAGE = "Google sign-in didn't work. Please try again.";
/** The user dismissed the popup, so there is nothing to report. */
const SILENT_CODES = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request"]);

/**
 * Where to go after sign-in. Read at call time (not via useSearchParams) so the
 * button works in any layout without needing a Suspense boundary around it.
 */
function nextFromLocation(): string {
  return safeRedirectPath(new URLSearchParams(window.location.search).get("next"));
}

/**
 * Google sign-in via Firebase Auth, then mints a server session cookie. When
 * the Google account has no Bingoal account yet, shows `ConfirmNewAccount` in
 * place of the button (and reports it through `onConfirmingChange`) so the user
 * confirms before anything is created.
 */
export function GoogleSignInButton({
  size = "lg",
  label = "Continue with Google",
  className,
  onConfirmingChange,
}: {
  size?: "sm" | "md" | "lg";
  label?: string;
  className?: string;
  /** Called with `true` while the new-account prompt is showing, `false` once it's gone. */
  onConfirmingChange?: (confirming: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [newAccount, setNewAccount] = useState<{ user: User; email: string | null } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const refocusButton = useRef(false);
  const router = useRouter();

  // After cancelling the prompt the button is back; hand focus to it. A layout
  // effect runs in the same commit that swaps the prompt for the button, so
  // focus never lingers on <body> in between.
  useLayoutEffect(() => {
    if (!newAccount && refocusButton.current) {
      refocusButton.current = false;
      buttonRef.current?.focus();
    }
  }, [newAccount]);

  function goToNext() {
    router.push(nextFromLocation());
    router.refresh();
  }

  async function signIn() {
    setLoading(true);
    setMessage(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const session = await establishServerSession(result.user);
      if (session.status === "needsAccount") {
        setNewAccount({ user: result.user, email: session.email });
        setLoading(false);
        onConfirmingChange?.(true);
        return;
      }

      goToNext();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code && SILENT_CODES.has(code)) {
        // The user closed the popup themselves; nothing to report.
      } else if (code === "auth/account-exists-with-different-credential") {
        setMessage(COLLISION_MESSAGE);
      } else {
        console.error("Google sign-in failed", error);
        setMessage(GENERIC_MESSAGE);
      }
      setLoading(false);
    }
  }

  if (newAccount) {
    return (
      <ConfirmNewAccount
        user={newAccount.user}
        email={newAccount.email}
        onCreated={goToNext}
        onCancelled={() => {
          refocusButton.current = true;
          setNewAccount(null);
          onConfirmingChange?.(false);
          router.push(signInPathFor(nextFromLocation()));
        }}
      />
    );
  }

  return (
    <>
      <Button
        ref={buttonRef}
        variant="outline"
        size={size}
        onClick={signIn}
        loading={loading}
        className={className}
      >
        {loading ? null : <GoogleGlyph />}
        {loading ? "Signing in…" : label}
      </Button>
      {message ? (
        <p role="alert" className="text-destructive mt-3 text-center text-sm">
          {message}
        </p>
      ) : null}
    </>
  );
}

function GoogleGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.24 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}
