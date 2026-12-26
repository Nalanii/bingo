import Link from "next/link";
import { Grid3x3, Users } from "lucide-react";
import { getUser } from "@/lib/auth";
import { getOwnProfile, type OwnProfile } from "@/lib/firestore/profiles";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { GuardedLink } from "@/components/guarded-link";
import { NavLink } from "@/components/nav-link";
import { SignOutButton } from "@/components/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import { BingoGlyph } from "@/lib/cards/bingo-mark";

/**
 * Shared header rendered on every page (landing, dashboard, card play view)
 * via the root layout. Adapts to auth state: signed-out visitors get the
 * wordmark plus a sign-in affordance, signed-in users get links to their
 * cards and their friends, a link to their profile (avatar plus name), and a sign-out control.
 */
export async function SiteHeader() {
  const user = await getUser();
  let profile: OwnProfile | null = null;
  if (user) {
    try {
      profile = await getOwnProfile(user.uid);
    } catch (error) {
      // The header is on every page; a failed profile read falls back to the
      // initial avatar rather than taking the whole page down.
      console.error("SiteHeader: failed to load profile", error);
    }
  }

  return (
    <header className="border-border bg-background/80 sticky top-0 z-20 border-b-2 backdrop-blur">
      <nav
        aria-label="Main"
        className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3"
      >
        <GuardedLink
          href={user ? "/dashboard" : "/"}
          className="font-display flex shrink-0 items-center gap-2 text-xl font-bold"
        >
          <BingoGlyph size={28} />
          <span>
            <span className="text-primary-on-surface">B</span>
            <span className="text-secondary">i</span>
            <span className="text-success-on-surface">n</span>
            <span className="text-primary-on-surface">g</span>
            <span className="text-accent-on-surface">o</span>
            al
          </span>
        </GuardedLink>
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          {user ? (
            <>
              <NavLink
                href="/dashboard"
                activePrefixes={["/dashboard/cards"]}
                className="hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <Grid3x3 aria-hidden="true" className="size-4" />
                {/* Icon-only on phones so the profile link fits beside it. */}
                <span className="sr-only sm:not-sr-only">My Cards</span>
              </NavLink>
              <NavLink
                href="/dashboard/friends"
                activePrefixes={["/dashboard/friends"]}
                className="hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <Users aria-hidden="true" className="size-4" />
                {/* Icon-only on phones so the profile link fits beside it. */}
                <span className="sr-only sm:not-sr-only">Friends</span>
              </NavLink>
              <NavLink
                href="/dashboard/profile"
                activePrefixes={["/dashboard/profile"]}
                className="hover:bg-muted focus-visible:ring-ring inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full px-1.5 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none sm:pr-3"
              >
                <FriendAvatar
                  displayName={profile?.displayName ?? null}
                  avatarUrl={profile?.avatarUrl ?? null}
                  className="size-8 text-sm"
                />
                {/* The accessible name always contains the visible text (WCAG 2.5.3). */}
                <span className="sr-only sm:hidden">Your profile</span>
                <span className="hidden max-w-40 min-w-0 truncate sm:inline">
                  {friendName({ displayName: profile?.displayName ?? null })}
                  <span className="sr-only">, your profile</span>
                </span>
              </NavLink>
              <SignOutButton />
            </>
          ) : (
            <Link href="/sign-in" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Sign in
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
