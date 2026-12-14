import { Card, CardContent } from "@/components/ui/card";

/**
 * Suspense fallback for `/dashboard/friends/add/[code]`, shown while the code
 * and the friend's profile resolve. Shape-matches `page.tsx` (one centered card
 * with avatar, title, text and a button) so nothing shifts when it arrives.
 */
export default function AddFriendLoading() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 pt-4">
      <p role="status" className="sr-only">
        Loading invite…
      </p>
      <div aria-hidden="true">
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-10">
            <div className="skeleton size-20 rounded-full" />
            <div className="skeleton h-7 w-56 max-w-full rounded-[var(--radius-sm)]" />
            <div className="skeleton h-4 w-64 max-w-full rounded-[var(--radius-sm)]" />
            <div className="skeleton h-10 w-32 rounded-full" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
