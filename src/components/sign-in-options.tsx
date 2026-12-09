"use client";

import { useState } from "react";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { EmailLinkSignInForm } from "@/components/email-link-sign-in-form";
import { cn } from "@/lib/utils";

/**
 * Every way to sign in or create an account: Google, or a passwordless email
 * link. While Google's "new account?" prompt is up, the email option steps
 * aside so the prompt is the only thing to answer.
 */
export function SignInOptions({ className }: { className?: string }) {
  const [confirmingNewAccount, setConfirmingNewAccount] = useState(false);

  return (
    <div className={cn("flex w-full max-w-sm flex-col", className)}>
      <GoogleSignInButton
        size="lg"
        className="w-full"
        onConfirmingChange={setConfirmingNewAccount}
      />
      {/* Hidden rather than unmounted, so a "Check your inbox!" state survives a cancel. */}
      <div hidden={confirmingNewAccount}>
        <div className="my-4 flex items-center gap-3" aria-hidden="true">
          <span className="bg-border h-0.5 flex-1 rounded-full" />
          <span className="text-muted-foreground text-sm font-semibold">or</span>
          <span className="bg-border h-0.5 flex-1 rounded-full" />
        </div>
        <EmailLinkSignInForm />
      </div>
    </div>
  );
}
