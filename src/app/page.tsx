import Link from "next/link";
import { getUser } from "@/lib/auth";
import { buttonVariants } from "@/components/ui/button";
import { SignInOptions } from "@/components/sign-in-options";
import { MiniBingoPreview } from "@/components/mini-bingo-preview";
import { SignOutOnMount } from "@/components/sign-out-on-mount";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string | string[] }>;
}) {
  const [user, { deleted }] = await Promise.all([getUser(), searchParams]);
  const showDeletedMessage = deleted === "1" && !user;

  return (
    <main id="main-content" className="relative z-10 flex flex-1 flex-col items-center">
      <section className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-6 py-16 md:grid-cols-2 md:py-24">
        <div className="flex flex-col items-start gap-6 text-left">
          {showDeletedMessage ? (
            <>
              {/* The server already cleared the session; drop the client SDK's user too. */}
              <SignOutOnMount />
              <p
                role="status"
                className="border-border bg-card text-card-foreground max-w-md rounded-[var(--radius-md)] border-2 px-4 py-3 text-sm font-semibold shadow-[0_4px_0_0_rgba(0,0,0,0.15)]"
              >
                Your account has been deleted. Thanks for playing — you&apos;re always welcome back.{" "}
                <span aria-hidden="true">👋</span>
              </p>
            </>
          ) : null}
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-border bg-accent px-4 py-1.5 text-sm font-bold text-accent-foreground">
            <span aria-hidden="true">🎉</span> Goal &amp; event bingo, made easy
          </span>
          <h1 className="font-display text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl md:text-7xl">
            Turn anything into a{" "}
            <span className="text-primary-on-surface">B</span>
            <span className="text-secondary">I</span>
            <span className="text-success-on-surface">N</span>
            <span className="text-primary-on-surface">G</span>
            <span className="text-accent-on-surface">O</span>.
          </h1>
          <p className="max-w-md text-lg text-muted-foreground">
            Build a 3×3 or 5×5 card for anything you&apos;re chasing — a
            reading list, a bucket list, a year of adventures. Check squares
            off, count reps up, celebrate every line.
          </p>

          {user ? (
            <Link href="/dashboard" className={buttonVariants({ size: "lg" })}>
              Go to your cards →
            </Link>
          ) : (
            // Matches the lead paragraph's width so the sign-in buttons line up with it.
            <SignInOptions className="max-w-md" />
          )}
          <p className="text-xs text-muted-foreground lg:whitespace-nowrap">
            New to Bingoal? Same buttons — we&apos;ll set you up. Free, with
            as many cards as you like.
          </p>
        </div>

        <div className="flex justify-center md:justify-end">
          <MiniBingoPreview />
        </div>
      </section>
    </main>
  );
}
