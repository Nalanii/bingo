import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getUser } from "@/lib/auth";
import { getAccountDeletionSummary } from "@/lib/firestore/account";
import { getOwnProfile } from "@/lib/firestore/profiles";
import { DeleteAccountSection } from "./delete-account-section";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Your profile" };

/** The deletion counts, or null ones if they can't be loaded — the dialog then lists what goes without numbers. */
async function loadDeletionSummary(
  uid: string,
): Promise<{ cardCount: number | null; friendCount: number | null }> {
  try {
    return await getAccountDeletionSummary(uid);
  } catch (error) {
    // The counts are only shown in the delete dialog; don't take the profile page down for them.
    console.error("ProfilePage: failed to load account deletion summary", error);
    return { cardCount: null, friendCount: null };
  }
}

export default async function ProfilePage() {
  const user = await getUser();
  if (!user) redirect("/");

  const [profile, deletionSummary] = await Promise.all([
    getOwnProfile(user.uid),
    loadDeletionSummary(user.uid),
  ]);
  const email = profile.email ?? user.email;
  // Lets the delete dialog judge "recent sign-in" by the server's clock.
  // eslint-disable-next-line react-hooks/purity -- a Server Component renders once per request; this stamps that render's time for the client.
  const serverNow = Date.now();

  return (
    <div className="page-column flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <Link
            href="/dashboard"
            aria-label="Back to your cards"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <ArrowLeft aria-hidden="true" className="size-5" />
          </Link>
          <h1 className="font-display text-3xl font-bold">Your profile</h1>
        </div>
        <p className="text-muted-foreground">
          This is how your friends see you — pick a name and a face worth cheering{" "}
          {/* Keeps the ✨ on the same line as the last word at any width. */}
          <span className="whitespace-nowrap">
            for. <span aria-hidden="true">✨</span>
          </span>
        </p>
        {email ? (
          <p className="text-muted-foreground text-sm break-words">
            Signed in as <span className="text-foreground font-semibold">{email}</span>
          </p>
        ) : null}
      </div>

      <ProfileForm initialDisplayName={profile.displayName} initialAvatarUrl={profile.avatarUrl} />

      <DeleteAccountSection
        cardCount={deletionSummary.cardCount}
        friendCount={deletionSummary.friendCount}
        signedInAt={user.authTime}
        serverNow={serverNow}
      />
    </div>
  );
}
