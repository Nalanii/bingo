import { redirect } from "next/navigation";
import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { BackLink, BottomBackLink } from "@/components/back-link";
import { isCardArchived } from "@/lib/cards/archive";
import { isValidGridSize } from "@/lib/cards/grid";
import { CardBuilder } from "../../_builder/card-builder";
import type { PositionedSquareDraft } from "../../_builder/positions";
import type { CardSettings } from "../../_builder/types";
import { archiveCard, deleteCard, updateCard } from "./actions";
import { ArchiveCardButton } from "./archive-card-button";
import { DeleteCardButton } from "./delete-card-button";

export default async function EditCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await getOwnedCardOrNotFound(id);
  // Archived cards are view only, so there's nothing to edit.
  if (isCardArchived(card)) redirect(`/dashboard/cards/${card.id}/play`);

  const customSquare = card.squares.find((square) => square.isCustomFreeSpace);
  const initialSettings: CardSettings = {
    name: card.name,
    gridSize: isValidGridSize(card.gridSize) ? card.gridSize : 5,
    hasFreeSpace: card.hasFreeSpace,
    layout: card.layout,
    visibleToFriends: card.visibleToFriends,
    customFreeSpaceLabel: customSquare?.label ?? null,
    ...(customSquare?.hiddenFromFriends && { customFreeSpaceHiddenFromFriends: true }),
  };

  const initialSquares: PositionedSquareDraft[] = card.squares
    .filter((square) => !square.isFreeSpace && !square.isCustomFreeSpace)
    .sort((a, b) => a.position - b.position)
    .map((square) => ({
      id: square.id,
      label: square.label,
      kind: square.kind,
      goal: square.goal,
      position: square.position,
      ...(square.hiddenFromFriends && { hiddenFromFriends: true }),
    }));

  return (
    <div className="page-column flex flex-col gap-6">
      <h1 className="sr-only">Edit {card.name}</h1>
      <BackLink href="/dashboard" label="Back to your cards" />
      <CardBuilder
        mode="edit"
        initialSettings={initialSettings}
        initialSquares={initialSquares}
        onSave={updateCard.bind(null, card.id)}
      />
      <div className="flex flex-wrap items-start gap-3">
        <ArchiveCardButton onArchive={archiveCard.bind(null, card.id)} />
        <DeleteCardButton onDelete={deleteCard.bind(null, card.id)} />
      </div>
      <BottomBackLink href="/dashboard" label="Back to your cards" separated />
    </div>
  );
}
