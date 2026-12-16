"use client";

import * as React from "react";
import { useLinkStatus } from "next/link";
import { Spinner } from "@/components/ui/spinner";

/**
 * A link's label (text or icon) that swaps to a spinner while its parent
 * `<Link>` navigation is pending, so the click is acknowledged before the
 * next route's skeleton arrives. Must be rendered inside a `next/link`
 * `<Link>`.
 *
 * The label and spinner share one grid cell and the label only turns
 * invisible, so the link keeps its size. The link should carry an
 * `aria-label`, since the hidden label is not read while pending.
 */
export function PendingLinkLabel({
  children,
  spinnerClassName,
}: {
  children: React.ReactNode;
  /** Size the spinner to match an icon label, e.g. `"h-5 w-5"`. */
  spinnerClassName?: string;
}) {
  const { pending } = useLinkStatus();
  return (
    <span className="grid place-items-center">
      <span className={pending ? "invisible [grid-area:1/1]" : "[grid-area:1/1]"}>{children}</span>
      {pending && (
        <Spinner
          data-testid="link-pending-spinner"
          className={spinnerClassName ? `[grid-area:1/1] ${spinnerClassName}` : "[grid-area:1/1]"}
        />
      )}
    </span>
  );
}
