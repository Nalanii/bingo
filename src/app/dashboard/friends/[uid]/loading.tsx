import { Card, CardContent } from "@/components/ui/card";

const SKELETON_ROWS = 3;

/**
 * Suspense fallback for `/dashboard/friends/[uid]`, shown while the friendship
 * check and the friend's cards load. Shape-matches `page.tsx` (back link,
 * avatar and title, leaderboard rows) so nothing shifts when the real list arrives.
 */
export default function FriendCardsLoading() {
  return (
    <div className="page-column flex flex-col gap-6">
      <p role="status" className="sr-only">
        Loading their cards…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-6">
        <div className="flex items-center gap-1">
          <div className="-ml-2 flex size-11 shrink-0 items-center justify-center">
            <div className="skeleton size-5 rounded-full" />
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="skeleton size-10 shrink-0 rounded-full" />
            <div className="skeleton h-8 w-48 max-w-full rounded-[var(--radius-sm)]" />
          </div>
        </div>

        <ul className="flex flex-col gap-3">
          {Array.from({ length: SKELETON_ROWS }).map((_, index) => (
            <li key={index}>
              <Card>
                <CardContent className="flex items-center gap-2 px-4 py-4 sm:gap-3 sm:px-6">
                  <div className="skeleton h-6 w-6 shrink-0 rounded-full" />
                  <div className="skeleton size-12 shrink-0 rounded-[var(--radius-sm)] sm:size-16" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="skeleton h-5 w-2/3 rounded-[var(--radius-sm)]" />
                    <div className="skeleton h-2 w-full rounded-full" />
                    <div className="skeleton h-4 w-24 rounded-[var(--radius-sm)]" />
                  </div>
                  <div className="skeleton h-9 w-16 shrink-0 rounded-full" />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
