import { Eye } from "lucide-react";
import { getFriendCardOrNotFound } from "@/lib/cards/access";
import { isCardArchived } from "@/lib/cards/archive";
import { BackLink, BottomBackLink } from "@/components/back-link";
import { buildGridCompletionState } from "@/lib/cards/progress";
import { getCompletions } from "@/lib/firestore/completions";
import { getPublicProfile } from "@/lib/firestore/friends";
import { BingoGrid } from "@/components/bingo-grid";
import { friendName } from "@/components/friend-avatar";

/** A friend's card, view-only: the same board as the play view, minus every control. */
export default async function FriendCardPage({
  params,
}: {
  params: Promise<{ uid: string; cardId: string }>;
}) {
  const { uid, cardId } = await params;
  // The profile doesn't depend on the card, so it loads alongside the access
  // check. The no-op catch keeps a rejection from going unhandled if the check
  // redirects or 404s first; awaiting the original promise still surfaces it.
  const profilePromise = getPublicProfile(uid);
  profilePromise.catch(() => {});

  const card = await getFriendCardOrNotFound(uid, cardId);
  const [completions, profile] = await Promise.all([getCompletions(card.id), profilePromise]);
  const { completedSquareIds, counts, latestCompletionDates } = buildGridCompletionState(
    card.squares,
    completions,
  );
  const name = profile ? friendName(profile) : friendName({ displayName: null });

  return (
    <div className="page-column flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <BackLink href={`/dashboard/friends/${uid}`} label={`Back to ${name}'s cards`} />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-bold sm:text-3xl">{card.name}</h1>
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Eye aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 truncate">
              {name}&rsquo;s card · just looking{isCardArchived(card) ? " · archived" : ""}
            </span>
          </p>
        </div>
      </div>
      <BingoGrid
        cardId={card.id}
        gridSize={card.gridSize}
        squares={card.squares}
        initialCompletedSquareIds={completedSquareIds}
        initialCounts={counts}
        initialLatestCompletionDates={latestCompletionDates}
        readOnly
        friendUid={uid}
      />
      <BottomBackLink href={`/dashboard/friends/${uid}`} label={`Back to ${name}'s cards`} />
    </div>
  );
}
