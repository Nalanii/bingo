import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * A collapsed "Archived (N)" section. A native `<details>`, closed by default,
 * so it opens with a click, tap, Enter or Space and screen readers announce
 * it as expanded or collapsed, with no client JavaScript.
 */
export function ArchivedSection({ count, children }: { count: number; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <details className="group">
        <summary className="hover:text-primary focus-visible:ring-ring focus-visible:ring-offset-background -mx-2 inline-flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-[var(--radius-md)] px-2 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <h2 id={headingId} className="font-display text-2xl font-bold">
            Archived ({count})
          </h2>
          <ChevronDown
            aria-hidden="true"
            className="size-6 transition-transform duration-200 group-open:rotate-180"
          />
        </summary>
        <div className="mt-4">{children}</div>
      </details>
    </section>
  );
}
