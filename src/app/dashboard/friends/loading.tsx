import { Card, CardContent, CardHeader } from "@/components/ui/card";

const SKELETON_ROWS = 3;

/**
 * Suspense fallback for `/dashboard/friends`, shown while the friend code and
 * friend list load. Shape-matches `page.tsx` (title row, friend-code card, crew
 * rows) so nothing shifts when the real content arrives.
 */
export default function FriendsLoading() {
  return (
    <div className="page-column flex flex-col gap-6">
      <p role="status" className="sr-only">
        Loading friends…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-6">
        <div className="flex items-center gap-1">
          <div className="-ml-2 flex size-11 shrink-0 items-center justify-center">
            <div className="skeleton size-5 rounded-full" />
          </div>
          <div className="skeleton h-9 w-36 rounded-[var(--radius-sm)]" />
        </div>

        <Card>
          <CardHeader>
            <div className="skeleton h-6 w-48 rounded-[var(--radius-sm)]" />
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <div className="skeleton h-4 w-full rounded-[var(--radius-sm)]" />
              <div className="skeleton h-4 w-3/4 rounded-[var(--radius-sm)]" />
            </div>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <div className="skeleton h-9 w-56 rounded-[var(--radius-sm)] sm:h-10" />
                <div className="flex gap-2">
                  <div className="skeleton h-11 w-36 rounded-full" />
                  <div className="skeleton h-11 w-28 rounded-full" />
                </div>
              </div>
              <div className="min-h-5" />
            </div>
            <div className="flex flex-col gap-2">
              <div className="skeleton h-5 w-40 rounded-[var(--radius-sm)]" />
              <div className="flex gap-2">
                <div className="skeleton h-11 w-full rounded-[var(--radius-md)]" />
                <div className="skeleton h-11 w-16 shrink-0 rounded-full" />
              </div>
            </div>
          </CardContent>
        </Card>

        <section className="flex flex-col gap-3">
          <div className="skeleton h-7 w-32 rounded-[var(--radius-sm)]" />
          <ul className="flex flex-col gap-3">
            {Array.from({ length: SKELETON_ROWS }).map((_, index) => (
              <li key={index}>
                <Card>
                  <CardContent className="flex items-center gap-3 py-4">
                    <div className="skeleton size-10 shrink-0 rounded-full" />
                    <div className="skeleton h-5 min-w-0 flex-1 rounded-[var(--radius-sm)]" />
                    <div className="skeleton h-9 w-20 shrink-0 rounded-full" />
                    <div className="skeleton h-9 w-16 shrink-0 rounded-full" />
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
