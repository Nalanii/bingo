const SKELETON_GRID_SIZE = 5;

/**
 * Placeholder board for the card loaders. The real grid size (3 or 5) isn't
 * known until the card loads, so this shows a 5×5 grid as a representative
 * default shape. Decorative: callers wrap it in an `aria-hidden` container.
 */
export function SkeletonBingoGrid() {
  return (
    <div
      className="mx-auto grid w-full max-w-xl gap-1.5 sm:gap-2 md:gap-3"
      style={{
        gridTemplateColumns: `repeat(${SKELETON_GRID_SIZE}, minmax(0, 1fr))`,
      }}
    >
      {Array.from({ length: SKELETON_GRID_SIZE * SKELETON_GRID_SIZE }).map((_, index) => (
        <div
          key={index}
          className="border-border skeleton aspect-square rounded-[var(--radius-sm)] border-2"
        />
      ))}
    </div>
  );
}
