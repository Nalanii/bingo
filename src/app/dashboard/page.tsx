import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { listCardsAndDraftsByOwner, type CardSummary } from "@/lib/firestore/cards";
import { draftProgress } from "@/lib/cards/drafts";
import { splitArchivedCards } from "@/lib/cards/archive";
import { DeleteDraftButton } from "./delete-draft-button";
import { CardInvites, InviteGoneNotice } from "./card-invites";
import { listCardInvites } from "@/lib/firestore/card-sharing";
import { deleteDraft } from "./cards/drafts/actions";
import { getCompletionCountsBySquare } from "@/lib/firestore/completions";
import { computeCardProgressFromCounts, type CardProgress } from "@/lib/cards/progress";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { Tooltip } from "@/components/ui/tooltip";
import { ArchivedSection } from "@/components/archived-section";
import { PendingLinkLabel } from "@/components/pending-link-label";
import { cn } from "@/lib/utils";

/**
 * Cycled per-card so the grid reads as a lively set of cards rather than a
 * uniform stack — purely decorative, no meaning tied to a specific color.
 */
const ACCENT_CLASSES = ["before:bg-primary", "before:bg-accent", "before:bg-success"] as const;

/**
 * The meta line's ⭐ / 🙈 icons are focusable (`tabIndex={0}`) so keyboard
 * users can reveal their tooltips; this ring matches the app's other controls.
 */
const META_ICON_CLASS =
  "inline-flex items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** A one-off status line shown after a redirect back here (draft saved, card archived, …). */
const NOTICE_CLASS =
  "border-border bg-card text-card-foreground rounded-[var(--radius-md)] border-2 px-4 py-3 text-sm font-semibold shadow-[0_4px_0_0_rgba(0,0,0,0.15)]";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    draftSaved?: string | string[];
    archived?: string | string[];
    inviteGone?: string | string[];
  }>;
}) {
  const [user, { draftSaved, archived: archivedNotice, inviteGone }] = await Promise.all([
    getUser(),
    searchParams,
  ]);
  // The proxy only checks that a session cookie exists, so this is the real
  // check: an invalid or expired cookie gets here and is sent back to sign in.
  if (!user) redirect("/");

  const [{ cards, drafts }, invites] = await Promise.all([
    listCardsAndDraftsByOwner(user.uid),
    // Invitations are extra: the user's own cards still show if they can't load.
    listCardInvites(user.uid).catch((error: unknown) => {
      console.error("DashboardPage: failed to list card invitations", error);
      return [];
    }),
  ]);
  const { active, archived } = splitArchivedCards(cards);
  const progressByCardId = Object.fromEntries(
    await Promise.all(
      cards.map(async (card) => {
        const counts = await getCompletionCountsBySquare(card.id);
        return [
          card.id,
          computeCardProgressFromCounts(card.gridSize, card.squares, counts),
        ] as const;
      }),
    ),
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">My Cards</h1>
        <Link href="/dashboard/cards/new" className={buttonVariants()}>
          + New card
        </Link>
      </div>

      {draftSaved === "1" ? (
        <p role="status" className={NOTICE_CLASS}>
          Draft saved! Come back whenever inspiration strikes. <span aria-hidden="true">✨</span>
        </p>
      ) : null}

      {archivedNotice === "1" ? (
        <p role="status" className={NOTICE_CLASS}>
          Card archived. Find it under Archived below. <span aria-hidden="true">📦</span>
        </p>
      ) : null}

      {inviteGone === "1" ? <InviteGoneNotice className={NOTICE_CLASS} /> : null}

      <CardInvites invites={invites} />

      {active.length === 0 ? (
        <Card className="[animation:fade-in_300ms_ease-out] border-dashed">
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <span
              aria-hidden="true"
              className="[animation:wobble_2.4s_ease-in-out_infinite] text-5xl"
            >
              🎲
            </span>
            <div>
              <CardTitle>{archived.length > 0 ? "No active cards" : "No cards yet"}</CardTitle>
              <p className="text-muted-foreground mt-1">
                {drafts.length > 0
                  ? "Finish a draft below or start a fresh card."
                  : archived.length > 0
                    ? "Everything's archived. Start a fresh card!"
                    : "Make your first bingo card and start chasing that line."}
              </p>
            </div>
            <Link href="/dashboard/cards/new" className={buttonVariants()}>
              Create a card
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {active.map((card, index) => (
            <Card
              key={card.id}
              className={cn(
                "relative overflow-hidden transition-transform duration-150 before:absolute before:inset-x-0 before:top-0 before:h-1.5 hover:-translate-y-1",
                ACCENT_CLASSES[index % ACCENT_CLASSES.length],
              )}
            >
              <CardContent className="flex flex-col gap-4 py-6">
                <CardTileBody card={card} progress={progressByCardId[card.id]} />
                <Link
                  href={`/dashboard/cards/${card.id}/play`}
                  aria-label={`Open ${card.name}`}
                  className={buttonVariants({
                    variant: "primary",
                    size: "md",
                    className: "w-full",
                  })}
                >
                  <PendingLinkLabel>Open card</PendingLinkLabel>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {drafts.length > 0 ? (
        <section aria-labelledby="drafts-heading" className="flex flex-col gap-4">
          <h2 id="drafts-heading" className="font-display text-2xl font-bold">
            Drafts
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {drafts.map((draft) => {
              const { filled, total } = draftProgress(draft);
              return (
                <Card key={draft.id} className="border-dashed">
                  <CardContent className="flex flex-col gap-4 py-6">
                    <div className="flex flex-col gap-1">
                      <CardTitle className="truncate">{draft.name}</CardTitle>
                      <p className="text-muted-foreground text-sm">
                        {draft.gridSize}×{draft.gridSize} · {filled} of {total} squares
                      </p>
                    </div>
                    <Link
                      href={`/dashboard/cards/${draft.id}/draft`}
                      aria-label={`Keep building ${draft.name}`}
                      className={buttonVariants({
                        variant: "primary",
                        size: "md",
                        className: "w-full",
                      })}
                    >
                      <PendingLinkLabel>Keep building</PendingLinkLabel>
                    </Link>
                    <DeleteDraftButton
                      draftName={draft.name}
                      onDelete={deleteDraft.bind(null, draft.id)}
                    />
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}

      {archived.length > 0 ? (
        <ArchivedSection count={archived.length}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {archived.map((card) => (
              <Card key={card.id} className="bg-muted shadow-none">
                <CardContent className="flex flex-col gap-4 py-6">
                  <CardTileBody card={card} progress={progressByCardId[card.id]} archived />
                  <Link
                    href={`/dashboard/cards/${card.id}/play`}
                    aria-label={`View ${card.name}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "md",
                      className: "w-full",
                    })}
                  >
                    <PendingLinkLabel>View</PendingLinkLabel>
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </ArchivedSection>
      ) : null}
    </div>
  );
}

/**
 * A card tile's name, BINGO/BLACKOUT badges, meta line and progress bar,
 * shared by the active and archived grids. Archived cards are view only, so
 * they get no Edit link, and their progress track stays visible on the muted tile.
 */
function CardTileBody({
  card,
  progress,
  archived = false,
}: {
  card: CardSummary;
  progress: CardProgress;
  archived?: boolean;
}) {
  const percent =
    progress.totalCount === 0
      ? 0
      : Math.round((progress.completedCount / progress.totalCount) * 100);
  const hasCustomFreeSpace = card.squares.some((square) => square.isCustomFreeSpace);
  const freeSpaceLabel = hasCustomFreeSpace ? "Has a custom free space" : "Has a free space";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <CardTitle className="min-w-0 truncate">{card.name}</CardTitle>
        <div className="flex shrink-0 items-center gap-1.5">
          {progress.hasBingo && (
            <span className="bg-accent text-accent-foreground rounded-full px-2 py-0.5 text-xs font-bold">
              BINGO!
            </span>
          )}
          {progress.isBlackout && (
            <span className="border-primary from-accent via-primary to-accent text-primary-foreground rounded-full border-2 bg-gradient-to-r bg-[length:200%_100%] px-2 py-0.5 text-xs font-bold">
              BLACKOUT!
            </span>
          )}
        </div>
      </div>
      <p className="text-muted-foreground text-sm">
        {card.gridSize}×{card.gridSize} · {card.squares.length} squares
        {/* The `·` separators sit outside each Tooltip so the
            trigger is only the emoji and the bubble centers on it. */}
        {card.hasFreeSpace && (
          <>
            <span aria-hidden="true" className="ml-1.5">
              ·
            </span>{" "}
            <Tooltip label={freeSpaceLabel}>
              <span role="img" tabIndex={0} className={META_ICON_CLASS} aria-label={freeSpaceLabel}>
                <span aria-hidden="true">{hasCustomFreeSpace ? "🌟" : "⭐"}</span>
              </span>
            </Tooltip>
          </>
        )}
        {!card.visibleToFriends && (
          <>
            <span aria-hidden="true" className="ml-1.5">
              ·
            </span>{" "}
            <Tooltip label="Hidden from friends">
              <span
                role="img"
                tabIndex={0}
                className={META_ICON_CLASS}
                aria-label="Hidden from friends"
              >
                <span aria-hidden="true">🙈</span>
              </span>
            </Tooltip>
          </>
        )}
      </p>
      <div className="flex flex-col gap-1">
        <div className={cn("h-2 overflow-hidden rounded-full", archived ? "bg-card" : "bg-muted")}>
          <div
            className="bg-success h-full rounded-full transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-xs">
            {Math.round(progress.completedCount)}/{progress.totalCount} done
          </p>
          {!archived && (
            <Link
              href={`/dashboard/cards/${card.id}/edit`}
              aria-label={`Edit ${card.name}`}
              className="text-muted-foreground -my-2 inline-flex min-h-11 items-center px-2 py-2 text-xs hover:underline"
            >
              <PendingLinkLabel spinnerClassName="h-3.5 w-3.5">Edit</PendingLinkLabel>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
