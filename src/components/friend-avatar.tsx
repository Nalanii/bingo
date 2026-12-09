import { cn } from "@/lib/utils";

/** A user's profile display name (from Google or set by them), or a playful stand-in when there is none. */
export function friendName(profile: { displayName: string | null }): string {
  return profile.displayName?.trim() || "Mystery player";
}

/**
 * A user's round avatar: their profile picture (their Google photo or one they
 * uploaded, which arrives as a signed Storage URL), or their initial on a
 * colored bubble when there's no picture. Decorative — callers always show or
 * label the name next to it — so it carries no alt text.
 */
export function FriendAvatar({
  displayName,
  avatarUrl,
  className,
}: {
  displayName: string | null;
  avatarUrl: string | null;
  className?: string;
}) {
  const shared = cn("size-10 shrink-0 rounded-full border-2 border-border object-cover", className);

  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote profile photo (Google or signed Storage URL); not worth configuring next/image remote patterns for a tiny avatar.
      <img src={avatarUrl} alt="" referrerPolicy="no-referrer" className={shared} />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        shared,
        "bg-secondary font-display text-secondary-foreground inline-flex items-center justify-center font-bold",
      )}
    >
      {friendName({ displayName }).charAt(0).toUpperCase()}
    </span>
  );
}
