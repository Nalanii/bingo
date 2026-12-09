"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

function matchesPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Header link that highlights itself when the current route belongs to its
 * section. `href` counts as an exact match; `activePrefixes` extends the
 * section to nested routes (e.g. a card's play view under My Cards).
 */
export function NavLink({
  href,
  activePrefixes = [],
  className,
  children,
}: {
  href: string;
  activePrefixes?: string[];
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const exact = pathname === href;
  const active = exact || activePrefixes.some((p) => matchesPrefix(pathname, p));

  return (
    <Link
      href={href}
      // "page" on the exact route, "true" when inside the section.
      aria-current={exact ? "page" : active ? "true" : undefined}
      className={cn(
        className,
        active && "bg-muted text-primary-on-surface",
      )}
    >
      {children}
    </Link>
  );
}
