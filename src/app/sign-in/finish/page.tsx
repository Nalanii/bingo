import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { EmailLinkFinish } from "@/components/email-link-finish";

export const metadata: Metadata = { title: "Finish signing in" };

export default function SignInFinishPage() {
  return (
    <main
      id="main-content"
      className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-12"
    >
      <Card className="flex w-full max-w-md flex-col items-center gap-6 p-6 text-center sm:p-8">
        <h1 className="font-display text-3xl font-bold tracking-tight">Finish signing in</h1>
        <EmailLinkFinish />
      </Card>
    </main>
  );
}
