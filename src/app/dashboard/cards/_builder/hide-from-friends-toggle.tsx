"use client";

import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * 🙈 on/off button that hides one square from friends. `label` names the
 * square and stays the same in both states; `aria-pressed` carries the state.
 */
export function HideFromFriendsToggle({
  label,
  hidden,
  onChange,
}: {
  label: string;
  hidden: boolean;
  onChange: (hidden: boolean) => void;
}) {
  return (
    <Tooltip label={hidden ? "Hidden from friends" : "Hide from friends"} className="shrink-0">
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={label}
        aria-pressed={hidden}
        className={cn("relative text-lg", hidden ? "border-secondary bg-muted" : "border-dashed")}
        onClick={() => onChange(!hidden)}
      >
        <span aria-hidden="true" className={cn(!hidden && "opacity-50 grayscale")}>
          🙈
        </span>
        {hidden ? (
          <span
            aria-hidden="true"
            className="bg-secondary text-secondary-foreground absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full"
          >
            <Check className="size-2.5" strokeWidth={4} />
          </span>
        ) : null}
      </Button>
    </Tooltip>
  );
}

/**
 * Shown beside the toggles while the whole card is hidden, when they change
 * nothing yet. `children` finishes the sentence, starting with the button(s).
 */
export function HiddenCardNote({ children }: { children: string }) {
  return (
    <p className="text-muted-foreground text-sm">
      Your whole card is hidden from friends, so the <span aria-hidden="true">🙈</span> {children}
    </p>
  );
}
