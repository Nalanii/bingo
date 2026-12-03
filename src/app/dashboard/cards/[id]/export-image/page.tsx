import type { Metadata } from "next";
import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { ExportImageViewer } from "@/components/export-image-viewer";
import { exportPageLabel, planExport } from "@/lib/cards/export-pages";
import { getCompletions } from "@/lib/firestore/completions";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const card = await getOwnedCardOrNotFound(id);
  return { title: `${card.name} — export` };
}

/**
 * A real app page (not a raw image response) wrapping the export-image PNG —
 * so opening it in a new tab shows the site's favicon/title like any other
 * page, and the browser's native image viewer (right-click to save/copy)
 * handles the rest. See GitHub issue #60.
 */
export default async function ExportImagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const card = await getOwnedCardOrNotFound(id);
  const completions = await getCompletions(id);
  const { pages, version } = planExport(card, completions, true);

  return (
    <div className="flex flex-col items-center gap-4 py-6 text-center">
      <p className="text-muted-foreground max-w-sm text-sm">
        Right-click (or press and hold) an image below to save, copy, or share it. Use Download to save one image, or
        Save all to save them all.
      </p>
      <ExportImageViewer
        src={`/dashboard/cards/${id}/export-image/image`}
        alt={`${card.name} bingo card`}
        cardName={card.name}
        pageLabels={pages.map(exportPageLabel)}
        version={version}
      />
    </div>
  );
}
