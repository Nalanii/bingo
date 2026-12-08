import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getUser } from "@/lib/auth";
import { ensureFriendCode, listFriends } from "@/lib/firestore/friends";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { AddFriendForm } from "./add-friend-form";
import { FriendCodeShare } from "./friend-code-share";
import { RemoveFriendButton } from "./remove-friend-button";

export default async function FriendsPage() {
  const user = await getUser();
  if (!user) redirect("/");

  const [code, friends] = await Promise.all([ensureFriendCode(user.uid), listFriends(user.uid)]);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Link
          href="/dashboard"
          aria-label="Back to your cards"
          className="text-muted-foreground hover:text-foreground shrink-0 rounded-[var(--radius-sm)] p-1 transition-colors"
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Link>
        <h1 className="font-display text-3xl font-bold">Friends</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            Your friend code <span aria-hidden="true">🎟️</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <p className="text-muted-foreground text-sm">
            Send it to a friend — once they add you, you can both peek at each other&rsquo;s cards.
            Look, don&rsquo;t touch: nobody can mark squares but the card&rsquo;s owner.
          </p>
          <FriendCodeShare code={code} />
          <AddFriendForm />
        </CardContent>
      </Card>

      <section aria-labelledby="friends-heading" className="flex flex-col gap-3">
        <h2 id="friends-heading" className="font-display text-xl font-bold">
          Your crew{friends.length > 0 ? ` (${friends.length})` : ""}
        </h2>

        {friends.length === 0 ? (
          <Card className="[animation:fade-in_300ms_ease-out] border-dashed">
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <span
                aria-hidden="true"
                className="[animation:wobble_2.4s_ease-in-out_infinite] text-5xl"
              >
                👯
              </span>
              <p className="text-muted-foreground">
                No friends here yet. Share your code and start a little friendly rivalry.
              </p>
            </CardContent>
          </Card>
        ) : (
          <ul className="flex flex-col gap-3">
            {friends.map((friend) => {
              const name = friendName(friend);
              return (
                <li key={friend.uid}>
                  <Card>
                    <CardContent className="flex items-center gap-3 py-4">
                      <FriendAvatar displayName={friend.displayName} avatarUrl={friend.avatarUrl} />
                      <p className="min-w-0 flex-1 truncate font-semibold">{name}</p>
                      <RemoveFriendButton friendUid={friend.uid} name={name} />
                      <Link
                        href={`/dashboard/friends/${friend.uid}`}
                        aria-label={`See ${name}'s cards`}
                        className={buttonVariants({ size: "sm", className: "shrink-0" })}
                      >
                        Cards
                      </Link>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
