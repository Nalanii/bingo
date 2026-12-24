/**
 * Small 🙈 sticker on the top-left corner of a square its owner hides from
 * friends. Decorative: the square says "hidden from friends" in text. The
 * square must be `relative`.
 *
 * Below sm it rises above the square's top edge but stays inside its left one:
 * `BingoGrid` clips the x-axis flush with the first column there, and a phone
 * square has no spare room over its label. From sm up it straddles the corner,
 * mirroring the completion stamp on the right.
 */
export function HiddenSquareMarker() {
  return (
    <span
      aria-hidden="true"
      className="bg-card ring-control-border pointer-events-none absolute -top-2.5 left-0 z-[1] flex size-3 items-center justify-center rounded-full text-[0.5rem] leading-none shadow-sm ring-1 sm:-top-2 sm:-left-2 sm:size-5 sm:text-xs"
    >
      🙈
    </span>
  );
}
