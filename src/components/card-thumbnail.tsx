import type { Square } from "@/lib/firestore/cards";
import { cn } from "@/lib/utils";

/**
 * A tiny, decorative snapshot of a card's board: one colored tile per square
 * (free space, done, partway, or not yet), in the same colors `BingoGrid`
 * uses, so a list of cards reads at a glance. Labels are left out — at this
 * size they'd be noise — and it's hidden from assistive tech; the caller
 * states the progress in text.
 */
export function CardThumbnail({
  gridSize,
  squares,
  counts,
  className,
}: {
  gridSize: number;
  squares: Square[];
  counts: Record<string, number>;
  className?: string;
}) {
  const squaresByPosition = new Map(squares.map((square) => [square.position, square]));
  const slots = Array.from({ length: gridSize * gridSize }, (_, position) =>
    squaresByPosition.get(position),
  );

  return (
    <div
      aria-hidden="true"
      className={cn(
        "border-border bg-card grid size-16 shrink-0 gap-0.5 rounded-[var(--radius-sm)] border-2 p-1",
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
    >
      {slots.map((square, position) => {
        const count = square ? (counts[square.id] ?? 0) : 0;
        const isDone = square ? square.isFreeSpace || count >= square.goal : false;
        const isPartial = square ? !isDone && count > 0 : false;

        return (
          <span
            key={square?.id ?? position}
            className={cn(
              "rounded-[2px]",
              !square
                ? "bg-muted"
                : square.isFreeSpace
                  ? "bg-accent"
                  : isDone
                    ? "bg-success"
                    : isPartial
                      ? "bg-success/40"
                      : "bg-primary/15",
            )}
          />
        );
      })}
    </div>
  );
}
