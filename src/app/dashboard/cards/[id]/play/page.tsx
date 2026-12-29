import Link from "next/link";
import { Archive, ImageDown, Pencil } from "lucide-react";
import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { BackLink, BottomBackLink } from "@/components/back-link";
import { PendingLinkLabel } from "@/components/pending-link-label";
import { isCardArchived } from "@/lib/cards/archive";
import { buildGridCompletionState } from "@/lib/cards/progress";
import { getCompletions } from "@/lib/firestore/completions";
import { BingoGrid } from "@/components/bingo-grid";
import { deleteCard } from "../edit/actions";
import { DeleteCardButton } from "../edit/delete-card-button";
import { unarchiveCard } from "./actions";
import { ShareCardButton } from "./share-card-button";
import { UnarchiveCardButton } from "./unarchive-card-button";
import { UnarchivedNotice } from "./unarchived-notice";

export default async function CardGridPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ unarchived?: string | string[] }>;
}) {
  const [{ id }, { unarchived }] = await Promise.all([params, searchParams]);
  const card = await getOwnedCardOrNotFound(id);
  const archived = isCardArchived(card);

  const completions = await getCompletions(id);
  const { completedSquareIds, counts, latestCompletionDates } = buildGridCompletionState(
    card.squares,
    completions,
  );

  return (
    <div className="page-column flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <BackLink href="/dashboard" label="Back to your cards" />
        <h1 className="font-display min-w-0 flex-1 text-2xl font-bold wrap-anywhere sm:text-3xl">
          {card.name}
        </h1>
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
          {archived ? null : (
            <ShareCardButton
              cardId={card.id}
              cardName={card.name}
              hiddenSquareCount={card.squares.filter((square) => square.hiddenFromFriends).length}
            />
          )}
          {archived ? null : (
            <Link
              href={`/dashboard/cards/${card.id}/edit`}
              aria-label={`Edit ${card.name}`}
              className="text-muted-foreground hover:text-foreground shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors"
            >
              <PendingLinkLabel spinnerClassName="h-5 w-5">
                <Pencil aria-hidden="true" className="size-5" />
              </PendingLinkLabel>
            </Link>
          )}
        </div>
      </div>
      {archived ? (
        <div className="bg-muted border-border flex flex-col gap-3 rounded-[var(--radius-sm)] border-2 border-dashed px-3 py-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Archive aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
            <span>This card is archived, so it&rsquo;s view only.</span>
          </p>
          {/* The edit page (home of Delete) is closed to archived cards, so
              the owner deletes an archived card from here. */}
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <UnarchiveCardButton onUnarchive={unarchiveCard.bind(null, card.id)} />
            <DeleteCardButton onDelete={deleteCard.bind(null, card.id)} />
          </div>
        </div>
      ) : unarchived === "1" ? (
        <UnarchivedNotice />
      ) : null}
      {/* An archived card is view only, like a friend's: tapping a goal square
          opens its read-only history, which the owner may load too.
          The key remounts the grid with fresh state when unarchiving flips it. */}
      <BingoGrid
        key={archived ? "archived" : "active"}
        cardId={card.id}
        gridSize={card.gridSize}
        squares={card.squares}
        initialCompletedSquareIds={completedSquareIds}
        initialCounts={counts}
        initialLatestCompletionDates={latestCompletionDates}
        readOnly={archived}
        friendUid={archived ? card.ownerId : undefined}
      />
      <BottomBackLink href="/dashboard" label="Back to your cards" />
    </div>
  );
}
