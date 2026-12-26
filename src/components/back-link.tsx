import { ArrowLeft } from "lucide-react";
import { GuardedLink } from "@/components/guarded-link";
import { PendingLinkLabel } from "@/components/pending-link-label";
import { cn } from "@/lib/utils";

/**
 * The ← beside a page title. A 44px touch target, pulled left so the arrow
 * itself lines up with the page edge; shared so every titled page lines up.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <GuardedLink
      href={href}
      aria-label={label}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <PendingLinkLabel spinnerClassName="h-5 w-5">
        <ArrowLeft aria-hidden="true" className="size-5" />
      </PendingLinkLabel>
    </GuardedLink>
  );
}

/**
 * The matching Back link at the very end of a page, so a long page doesn't
 * need a scroll back up to leave. A visible "← label" text link with a 44px
 * touch target, in its own named landmark so it isn't confused with the top.
 * `separated` sets it off from the content above with a divider.
 */
export function BottomBackLink({
  href,
  label,
  separated = false,
}: {
  href: string;
  label: string;
  separated?: boolean;
}) {
  return (
    <nav
      aria-label="Page navigation, bottom"
      className={cn(separated && "border-border mt-6 border-t-2 pt-3")}
    >
      <GuardedLink
        href={href}
        aria-label={label}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 inline-flex min-h-11 items-center rounded-[var(--radius-sm)] px-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <PendingLinkLabel spinnerClassName="h-5 w-5">
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeft aria-hidden="true" className="size-4" />
            {label}
          </span>
        </PendingLinkLabel>
      </GuardedLink>
    </nav>
  );
}
