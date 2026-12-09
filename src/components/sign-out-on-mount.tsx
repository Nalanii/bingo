"use client";

import { useEffect, useRef } from "react";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/client";

/**
 * Signs the Firebase client SDK out once, on mount, and renders nothing. The
 * landing page renders it after an account deletion: the server has already
 * cleared the session cookie, and this drops the client SDK's copy of the
 * deleted user too. A failure is logged, never thrown.
 */
export function SignOutOnMount() {
  // Strict Mode runs effects twice in development; sign out only once.
  const signedOut = useRef(false);

  useEffect(() => {
    if (signedOut.current) return;
    signedOut.current = true;
    signOut(auth).catch((error: unknown) => {
      console.error("SignOutOnMount: sign out failed", error);
    });
  }, []);

  return null;
}
