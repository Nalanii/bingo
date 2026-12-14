import { SkeletonBingoGrid } from "@/components/skeleton-bingo-grid";

/**
 * Suspense fallback for `/dashboard/cards/[id]/play`, shown while `getCard`
 * and `getCompletions` are in flight.
 */
export default function CardGridLoading() {
  return (
    <div className="page-column flex flex-col gap-3">
      <p role="status" className="sr-only">
        Loading your card…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="skeleton size-7 rounded-[var(--radius-sm)]" />
          <div className="skeleton h-8 w-2/3 rounded-[var(--radius-sm)]" />
        </div>
        <SkeletonBingoGrid />
      </div>
    </div>
  );
}
