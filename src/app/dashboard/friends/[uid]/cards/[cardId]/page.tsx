import Link from "next/link";
import { ArrowLeft, Eye } from "lucide-react";
import { getFriendCardOrNotFound } from "@/lib/cards/access";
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
  const card = await getFriendCardOrNotFound(uid, cardId);

  const [completions, profile] = await Promise.all([
    getCompletions(card.id),
    getPublicProfile(uid),
  ]);
  const { completedSquareIds, counts, latestCompletionDates } = buildGridCompletionState(
    card.squares,
    completions,
  );
  const name = profile ? friendName(profile) : friendName({ displayName: null });

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3">
      <div className="flex items-center gap-2">
        <Link
          href={`/dashboard/friends/${uid}`}
          aria-label={`Back to ${name}'s cards`}
          className="text-muted-foreground hover:text-foreground shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors"
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-bold sm:text-3xl">{card.name}</h1>
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Eye aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 truncate">{name}&rsquo;s card · just looking</span>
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
      />
    </div>
  );
}
