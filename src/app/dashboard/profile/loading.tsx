import { Card, CardContent, CardHeader } from "@/components/ui/card";

/**
 * Suspense fallback for `/dashboard/profile`, shown while the profile loads.
 * Shape-matches `page.tsx` (heading, intro line, picture card, name card) so
 * there's no layout shift once the real content arrives.
 */
export default function ProfileLoading() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <p role="status" className="sr-only">
        Loading your profile…
      </p>
      <div aria-hidden="true" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <div className="skeleton h-9 w-48 rounded-[var(--radius-sm)]" />
          <div className="skeleton h-4 w-full max-w-sm rounded-[var(--radius-sm)]" />
        </div>
        <Card>
          <CardHeader>
            <div className="skeleton h-6 w-32 rounded-[var(--radius-sm)]" />
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="skeleton size-24 shrink-0 rounded-full" />
            <div className="flex w-full flex-col gap-2 sm:flex-row">
              <div className="skeleton h-11 w-full rounded-full sm:w-36" />
              <div className="skeleton h-11 w-full rounded-full sm:w-36" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="skeleton h-6 w-28 rounded-[var(--radius-sm)]" />
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="skeleton h-4 w-24 rounded-[var(--radius-sm)]" />
            <div className="skeleton h-11 w-full rounded-[var(--radius-md)]" />
            <div className="skeleton h-4 w-3/4 rounded-[var(--radius-sm)]" />
            <div className="flex gap-2">
              <div className="skeleton h-11 w-24 rounded-full" />
              <div className="skeleton h-11 w-28 rounded-full" />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
