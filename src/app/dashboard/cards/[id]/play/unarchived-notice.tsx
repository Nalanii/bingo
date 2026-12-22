"use client";

import * as React from "react";

/**
 * The "back in play" status shown after unarchiving. Unarchiving removes the
 * archived banner (and the focused Unarchive button with it), so this takes
 * focus on mount: keyboard and screen-reader users land here and hear it,
 * instead of being dropped back at the top of the page.
 */
export function UnarchivedNotice() {
  const ref = React.useRef<HTMLParagraphElement>(null);

  React.useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <p
      ref={ref}
      role="status"
      tabIndex={-1}
      className="border-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background rounded-[var(--radius-md)] border-2 px-4 py-3 text-sm font-semibold shadow-[0_4px_0_0_rgba(0,0,0,0.15)] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      Unarchived! Back in play. <span aria-hidden="true">🎉</span>
    </p>
  );
}
