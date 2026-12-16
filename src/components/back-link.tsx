import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PendingLinkLabel } from "@/components/pending-link-label";

/**
 * The ← beside a page title. A 44px touch target, pulled left so the arrow
 * itself lines up with the page edge; shared so every titled page lines up.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <PendingLinkLabel spinnerClassName="h-5 w-5">
        <ArrowLeft aria-hidden="true" className="size-5" />
      </PendingLinkLabel>
    </Link>
  );
}
