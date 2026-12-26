"use client";

import { useContext, useRef, type ComponentProps } from "react";
import Link from "next/link";
import { UnsavedChangesContext } from "@/lib/use-unsaved-changes";

type GuardedLinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

/**
 * A `next/link` that asks before leaving a form with unsaved changes. Modified
 * clicks (new tab) never reach `onNavigate`, so they aren't affected.
 */
export function GuardedLink({
  href,
  replace,
  scroll,
  onClick,
  onNavigate,
  ...props
}: GuardedLinkProps) {
  const { isDirty, confirmLeave, navigate } = useContext(UnsavedChangesContext);
  const anchorRef = useRef<HTMLAnchorElement | null>(null);

  function guard(event: { preventDefault: () => void }) {
    let cancelled = false;
    onNavigate?.({
      preventDefault: () => {
        cancelled = true;
        event.preventDefault();
      },
    });
    if (cancelled || !navigate || !isDirty()) return;
    // The current page doesn't unmount the form, so nothing would be lost.
    if (new URL(href, window.location.href).pathname === window.location.pathname) return;
    event.preventDefault();
    // Safari doesn't focus a clicked link, and the dialog returns focus to
    // whatever was focused when it opened.
    anchorRef.current?.focus();
    confirmLeave(() => navigate(href, { replace, scroll }));
  }

  return (
    <Link
      {...props}
      href={href}
      replace={replace}
      scroll={scroll}
      onClick={(event) => {
        anchorRef.current = event.currentTarget;
        onClick?.(event);
      }}
      // Only inside a provider; otherwise this stays a plain `Link`.
      onNavigate={navigate ? guard : onNavigate}
    />
  );
}
