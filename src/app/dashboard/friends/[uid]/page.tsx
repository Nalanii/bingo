import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { BackLink, BottomBackLink } from "@/components/back-link";
import { computeCardProgressFromCounts } from "@/lib/cards/progress";
import { listCardsByOwner } from "@/lib/firestore/cards";
import { getCompletionCountsBySquare } from "@/lib/firestore/completions";
import { areFriends, getPublicProfile } from "@/lib/firestore/friends";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { CardThumbnail } from "@/components/card-thumbnail";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { PendingLinkLabel } from "@/components/pending-link-label";

const MEDALS = ["🥇", "🥈", "🥉"] as const;

/** A friend's cards, ranked by how far along each one is — a little leaderboard. */
export default async function FriendCardsPage({ params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  const user = await getUser();
  if (!user) redirect("/");
  if (uid === user.uid) redirect("/dashboard");

  // The card list is fetched alongside the friendship check to save a round
  // trip; it's discarded unseen if the check fails.
  const [isFriend, profile, ownedCards] = await Promise.all([
    areFriends(user.uid, uid),
    getPublicProfile(uid),
    listCardsByOwner(uid),
  ]);
  // Not friends (or never were) 404s like a missing user, so a uid can't be probed.
  if (!isFriend || !profile) notFound();

  const name = friendName(profile);
  // listCardsByOwner excludes drafts, so only published cards reach this page.
  const cards = ownedCards.filter((card) => card.visibleToFriends);
  const ranked = (
    await Promise.all(
      cards.map(async (card) => {
        const counts = await getCompletionCountsBySquare(card.id);
        const progress = computeCardProgressFromCounts(card.gridSize, card.squares, counts);
        const ratio = progress.totalCount === 0 ? 0 : progress.completedCount / progress.totalCount;
        return { card, progress, ratio, counts };
      }),
    )
  ).sort((a, b) => b.ratio - a.ratio || Number(b.progress.hasBingo) - Number(a.progress.hasBingo));

  return (
    <div className="page-column flex flex-col gap-6">
      <div className="flex items-center gap-1">
        <BackLink href="/dashboard/friends" label="Back to friends" />
        <div className="flex min-w-0 items-center gap-3">
          <FriendAvatar displayName={profile.displayName} avatarUrl={profile.avatarUrl} />
          <h1 className="font-display min-w-0 truncate text-2xl font-bold sm:text-3xl">
            {name}&rsquo;s cards
          </h1>
        </div>
      </div>

      {ranked.length === 0 ? (
        <Card className="[animation:fade-in_300ms_ease-out] border-dashed">
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <span
              aria-hidden="true"
              className="[animation:wobble_2.4s_ease-in-out_infinite] text-5xl"
            >
              🙈
            </span>
            <p className="text-muted-foreground">
              Nothing to peek at yet — {name} hasn&rsquo;t shared any cards.
            </p>
          </CardContent>
        </Card>
      ) : (
        <ol className="flex flex-col gap-3">
          {ranked.map(({ card, progress, ratio, counts }, index) => {
            const percent = Math.round(ratio * 100);
            return (
              <li key={card.id}>
                <Card className="transition-transform duration-150 hover:-translate-y-0.5">
                  <CardContent className="flex items-center gap-2 px-4 py-4 sm:gap-3 sm:px-6">
                    {/* The <ol> already announces each card's place, so the medal is decorative. */}
                    <span
                      aria-hidden="true"
                      className="font-display text-muted-foreground w-6 shrink-0 text-center text-lg font-bold"
                    >
                      {MEDALS[index] ?? index + 1}
                    </span>
                    <CardThumbnail
                      gridSize={card.gridSize}
                      squares={card.squares}
                      counts={counts}
                      className="size-12 sm:size-16"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <CardTitle className="min-w-0 truncate text-base">{card.name}</CardTitle>
                        {progress.hasBingo && (
                          <span className="bg-accent text-accent-foreground shrink-0 rounded-full px-2 py-0.5 text-xs font-bold">
                            BINGO!
                          </span>
                        )}
                        {progress.isBlackout && (
                          <span className="border-primary from-accent via-primary to-accent text-primary-foreground shrink-0 rounded-full border-2 bg-gradient-to-r bg-[length:200%_100%] px-2 py-0.5 text-xs font-bold">
                            BLACKOUT!
                          </span>
                        )}
                      </div>
                      <div className="bg-muted h-2 overflow-hidden rounded-full">
                        <div
                          className="bg-success h-full rounded-full transition-[width]"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <p className="text-muted-foreground text-xs">
                        {Math.round(progress.completedCount)}/{progress.totalCount} done ·{" "}
                        {card.gridSize}×{card.gridSize}
                      </p>
                    </div>
                    <Link
                      href={`/dashboard/friends/${uid}/cards/${card.id}`}
                      aria-label={`Peek at ${card.name}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                        className: "shrink-0",
                      })}
                    >
                      <PendingLinkLabel>Peek</PendingLinkLabel>
                    </Link>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ol>
      )}

      <BottomBackLink href="/dashboard/friends" label="Back to friends" />
    </div>
  );
}
