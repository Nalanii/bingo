import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { EmailLinkSignInForm } from "@/components/email-link-sign-in-form";
import { cn } from "@/lib/utils";

/** Every way to sign in: Google, or a passwordless email link. */
export function SignInOptions({ className }: { className?: string }) {
  return (
    <div className={cn("flex w-full max-w-sm flex-col", className)}>
      <GoogleSignInButton size="lg" className="w-full" />
      <div className="my-4 flex items-center gap-3" aria-hidden="true">
        <span className="bg-border h-0.5 flex-1 rounded-full" />
        <span className="text-muted-foreground text-sm font-semibold">or</span>
        <span className="bg-border h-0.5 flex-1 rounded-full" />
      </div>
      <EmailLinkSignInForm />
    </div>
  );
}
