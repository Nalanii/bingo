import { cn } from "@/lib/utils";

/** A friend's display name, or a playful stand-in when their Google account has none. */
export function friendName(profile: { displayName: string | null }): string {
  return profile.displayName?.trim() || "Mystery player";
}

/**
 * A friend's round avatar: their Google photo, or their initial on a colored
 * bubble when there's no photo. Decorative — callers always show the name
 * next to it — so it carries no alt text.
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
      // eslint-disable-next-line @next/next/no-img-element -- remote Google profile photo; not worth configuring next/image remote patterns for a tiny avatar.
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
