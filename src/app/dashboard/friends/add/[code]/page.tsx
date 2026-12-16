import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { normalizeFriendCode } from "@/lib/friends/code";
import { areFriends, getPublicProfile, getUidForFriendCode } from "@/lib/firestore/friends";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { PendingLinkLabel } from "@/components/pending-link-label";
import { ConfirmAddFriend } from "./confirm-add-friend";

/**
 * Where an invite link (or a typed-in code) lands: shows whose code it is and
 * asks to confirm before adding them. Signed-out visitors are bounced through
 * sign-in by the proxy and brought straight back here.
 */
export default async function AddFriendPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params;
  const user = await getUser();
  if (!user) redirect("/");

  const code = normalizeFriendCode(rawCode);
  const friendUid = code ? await getUidForFriendCode(code) : null;
  const [profile, alreadyFriends] = friendUid
    ? await Promise.all([getPublicProfile(friendUid), areFriends(user.uid, friendUid)])
    : [null, false];

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 pt-4">
      <h1 className="sr-only">Add a friend</h1>
      <Card className="[animation:pop-in_200ms_ease-out]">
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          {!code || !friendUid || !profile ? (
            <>
              <span aria-hidden="true" className="text-5xl">
                🤔
              </span>
              <CardTitle>That code doesn&rsquo;t ring a bell</CardTitle>
              <p className="text-muted-foreground">
                Double-check it with your friend — codes are 8 letters and numbers.
              </p>
              <Link href="/dashboard/friends" className={buttonVariants({ variant: "outline" })}>
                Back to friends
              </Link>
            </>
          ) : friendUid === user.uid ? (
            <>
              <span aria-hidden="true" className="text-5xl">
                🪞
              </span>
              <CardTitle>Hey, that&rsquo;s you!</CardTitle>
              <p className="text-muted-foreground">
                That&rsquo;s your own friend code. Send it to someone else to team up.
              </p>
              <Link href="/dashboard/friends" className={buttonVariants({ variant: "outline" })}>
                Back to friends
              </Link>
            </>
          ) : (
            <>
              <FriendAvatar
                displayName={profile.displayName}
                avatarUrl={profile.avatarUrl}
                className="size-20 border-4"
              />
              {alreadyFriends ? (
                <>
                  <CardTitle>You&rsquo;re already friends with {friendName(profile)}</CardTitle>
                  <p className="text-muted-foreground">No need to add them twice. 🎉</p>
                  <Link
                    href={`/dashboard/friends/${friendUid}`}
                    aria-label={`See ${friendName(profile)}'s cards`}
                    className={buttonVariants()}
                  >
                    <PendingLinkLabel>See their cards</PendingLinkLabel>
                  </Link>
                </>
              ) : (
                <>
                  <CardTitle>Add {friendName(profile)} as a friend?</CardTitle>
                  <p className="text-muted-foreground">
                    You&rsquo;ll be able to peek at each other&rsquo;s cards. Only cards you both
                    keep visible to friends show up.
                  </p>
                  <ConfirmAddFriend code={code} />
                </>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
