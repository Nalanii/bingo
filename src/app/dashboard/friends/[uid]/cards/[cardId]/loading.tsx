import { SkeletonBingoGrid } from "@/components/skeleton-bingo-grid";

/**
 * Suspense fallback for `/dashboard/friends/[uid]/cards/[cardId]`, shown while
 * the friendship check and the card load. Shape-matches `page.tsx` (back link,
 * title, subtitle, board) so nothing shifts when the real card arrives.
 */
export default function FriendCardLoading() {
  return (
    <div className="page-column flex flex-col gap-3">
      <p role="status" className="sr-only">
        Loading their card…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex items-center gap-1">
          <div className="-ml-2 flex size-11 shrink-0 items-center justify-center">
            <div className="skeleton size-5 rounded-full" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="skeleton h-8 w-2/3 rounded-[var(--radius-sm)]" />
            <div className="skeleton h-4 w-1/2 rounded-[var(--radius-sm)]" />
          </div>
        </div>
        <SkeletonBingoGrid />
      </div>
    </div>
  );
}
