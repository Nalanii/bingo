import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getOwnedCardOrNotFound } from "@/lib/cards/access";
import { ExportImageViewer } from "@/components/export-image-viewer";
import { PendingLinkLabel } from "@/components/pending-link-label";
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
 * A real app page (not a raw image response) listing the export's 1080x1080
 * square PNG pages — the board, then one per note — so it shows the site's
 * favicon/title like any other page. It plans the pages server-side (hashing the
 * card's content into a `version` that keys the image URLs' caching) and hands
 * them to the client viewer, which offers a per-image Download and a Save all.
 * Right-click/press-and-hold on an image also works. It opens in the same tab
 * from the play page and has a back link to it. See GitHub issues #60, #64, #66
 * and #71.
 */
export default async function ExportImagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await getOwnedCardOrNotFound(id);
  const completions = await getCompletions(id);
  const { pages, version } = planExport(card, completions, true);

  return (
    <div className="flex flex-col items-center gap-4 py-6 text-center">
      <div className="flex w-full max-w-xl items-center gap-2">
        <Link
          href={`/dashboard/cards/${id}/play`}
          aria-label={`Back to ${card.name}`}
          className="text-muted-foreground hover:text-foreground shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors"
        >
          <PendingLinkLabel spinnerClassName="h-5 w-5">
            <ArrowLeft aria-hidden="true" className="size-5" />
          </PendingLinkLabel>
        </Link>
        <h1 className="font-display flex-1 text-left text-2xl font-bold sm:text-3xl">
          {card.name}
        </h1>
      </div>
      <p className="text-muted-foreground max-w-sm text-sm">
        Right-click (or press and hold) an image below to save, copy, or share it. Use Download to
        save one image, or Save all to save them all.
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
