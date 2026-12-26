import { getOwnedDraftOrNotFound } from "@/lib/cards/access";
import { BackLink, BottomBackLink } from "@/components/back-link";
import { firstDraftStep } from "@/lib/cards/drafts";
import { isValidGridSize, squareCount } from "@/lib/cards/grid";
import { CardBuilder } from "../../_builder/card-builder";
import { assignPositions, type PositionedSquareDraft } from "../../_builder/positions";
import type { CardSettings } from "../../_builder/types";
import { publishDraft, saveDraft } from "../../drafts/actions";

export default async function DraftCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const draft = await getOwnedDraftOrNotFound(id);

  const initialSettings: CardSettings = {
    name: draft.name,
    gridSize: isValidGridSize(draft.gridSize) ? draft.gridSize : 5,
    hasFreeSpace: draft.hasFreeSpace,
    layout: draft.layout,
    visibleToFriends: draft.visibleToFriends,
    customFreeSpaceLabel: draft.hasFreeSpace ? draft.customFreeSpaceLabel : null,
    ...(draft.hasFreeSpace &&
      draft.customFreeSpaceHiddenFromFriends && { customFreeSpaceHiddenFromFriends: true }),
  };

  const step = firstDraftStep(draft);
  // Positions are assigned here, on the server, so the review step renders the
  // same grid during SSR and hydration.
  let positionedSquares: PositionedSquareDraft[] | undefined;
  if (step === 3) {
    const total = squareCount(initialSettings.gridSize, initialSettings.hasFreeSpace);
    positionedSquares = assignPositions(draft.squares.slice(0, total), initialSettings);
  }

  return (
    <div className="page-column flex flex-col gap-6">
      <h1 className="sr-only">Finish {draft.name}</h1>
      <BackLink href="/dashboard" label="Back to your cards" />
      <CardBuilder
        mode="create"
        initialSettings={initialSettings}
        draft={{ squares: draft.squares, step, positionedSquares }}
        onSave={publishDraft.bind(null, draft.id)}
        onSaveDraft={saveDraft.bind(null, draft.id)}
      />
      <BottomBackLink href="/dashboard" label="Back to your cards" separated />
    </div>
  );
}
