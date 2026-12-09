import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getUser } from "@/lib/auth";
import { getOwnProfile } from "@/lib/firestore/profiles";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Your profile" };

export default async function ProfilePage() {
  const user = await getUser();
  if (!user) redirect("/");

  const profile = await getOwnProfile(user.uid);
  const email = profile.email ?? user.email;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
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
          This is how your friends see you — pick a name and a face worth cheering for.{" "}
          <span aria-hidden="true">✨</span>
        </p>
        {email ? (
          <p className="text-muted-foreground text-sm break-words">
            Signed in as <span className="text-foreground font-semibold">{email}</span>
          </p>
        ) : null}
      </div>

      <ProfileForm initialDisplayName={profile.displayName} initialAvatarUrl={profile.avatarUrl} />
    </div>
  );
}
