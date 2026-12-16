import Link from "next/link";
import { ImageDown, Pencil } from "lucide-react";
import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { BackLink, BottomBackLink } from "@/components/back-link";
import { PendingLinkLabel } from "@/components/pending-link-label";
import { buildGridCompletionState } from "@/lib/cards/progress";
import { getCompletions } from "@/lib/firestore/completions";
import { BingoGrid } from "@/components/bingo-grid";

export default async function CardGridPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await getOwnedCardOrNotFound(id);

  const completions = await getCompletions(id);
  const { completedSquareIds, counts, latestCompletionDates } = buildGridCompletionState(
    card.squares,
    completions,
  );

  return (
    <div className="page-column flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <BackLink href="/dashboard" label="Back to your cards" />
        <h1 className="font-display flex-1 text-2xl font-bold sm:text-3xl">{card.name}</h1>
        <div className="ml-1 flex shrink-0 items-center gap-2">
          <Link
            href={`/dashboard/cards/${card.id}/export-image`}
            aria-label={`Export ${card.name} as an image`}
            className="text-muted-foreground hover:text-foreground shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors"
          >
            <PendingLinkLabel spinnerClassName="h-5 w-5">
              <ImageDown aria-hidden="true" className="size-5" />
            </PendingLinkLabel>
          </Link>
          <Link
            href={`/dashboard/cards/${card.id}/edit`}
            aria-label={`Edit ${card.name}`}
            className="text-muted-foreground hover:text-foreground shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors"
          >
            <PendingLinkLabel spinnerClassName="h-5 w-5">
              <Pencil aria-hidden="true" className="size-5" />
            </PendingLinkLabel>
          </Link>
        </div>
      </div>
      <BingoGrid
        cardId={card.id}
        gridSize={card.gridSize}
        squares={card.squares}
        initialCompletedSquareIds={completedSquareIds}
        initialCounts={counts}
        initialLatestCompletionDates={latestCompletionDates}
      />
      <BottomBackLink href="/dashboard" label="Back to your cards" />
    </div>
  );
}
