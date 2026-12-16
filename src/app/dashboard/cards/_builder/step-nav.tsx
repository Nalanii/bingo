import * as React from "react";
import { Button } from "@/components/ui/button";

const STEP_NAMES = ["Settings", "Squares", "Review"] as const;

/**
 * The builder's step bar: where you are, a Back button, and the step's
 * actions. Each step renders it at the top and the bottom of its card, with
 * the same handlers, so long forms never need a scroll to move on.
 */
export function StepNav({
  step,
  position,
  onBack,
  backDisabled,
  children,
}: {
  step: 1 | 2 | 3;
  position: "top" | "bottom";
  onBack?: () => void;
  backDisabled?: boolean;
  /** The step's action buttons (Save draft, Next, …), shown on the right. */
  children: React.ReactNode;
}) {
  return (
    <nav
      aria-label={`Card builder steps, ${position}`}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2"
    >
      <p className="text-muted-foreground basis-full text-sm font-semibold sm:order-2 sm:basis-auto">
        Step {step} of {STEP_NAMES.length} · {STEP_NAMES[step - 1]}
      </p>
      {onBack ? (
        <Button variant="outline" onClick={onBack} disabled={backDisabled} className="sm:order-1">
          ← Back
        </Button>
      ) : null}
      <div className="ml-auto flex flex-wrap justify-end gap-2 sm:order-3">{children}</div>
    </nav>
  );
}

/** Scrolls an element to the middle of the screen, where the browser can. */
export function scrollToCenter(element: Element | null | undefined) {
  element?.scrollIntoView?.({ block: "center", behavior: "smooth" });
}
