import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/redirect";
import { Card } from "@/components/ui/card";
import { SignInOptions } from "@/components/sign-in-options";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const user = await getUser();
  if (user) {
    const { next } = await searchParams;
    redirect(safeRedirectPath(typeof next === "string" ? next : null));
  }

  return (
    <main
      id="main-content"
      className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-12"
    >
      <Card className="flex w-full max-w-md flex-col items-center gap-6 p-6 text-center sm:p-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-3xl font-bold tracking-tight">
            Sign in or create an account
          </h1>
          <p className="text-muted-foreground">
            Your cards are waiting. New to Bingoal? Same buttons — we&apos;ll set you up.
          </p>
        </div>
        <SignInOptions />
      </Card>
    </main>
  );
}
