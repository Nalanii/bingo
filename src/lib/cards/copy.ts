import type {
  Card,
  CreateCardInput,
  DraftFields,
  DraftSquare,
  Square,
} from "@/lib/firestore/cards";
import { shuffled } from "./shuffle";

export type CardCopy =
  | { kind: "card"; fields: Omit<CreateCardInput, "ownerId"> }
  | { kind: "draft"; fields: DraftFields };

/** What moves between squares when shuffling. A hidden square's label is never read. */
function toContents(square: Square): DraftSquare {
  if (square.hiddenFromFriends) return { label: "", kind: "CHECK", goal: 1 };
  return { label: square.label, kind: square.kind, goal: square.goal };
}

function sameContents(a: DraftSquare[], b: DraftSquare[]): boolean {
  return a.every(
    (item, i) => item.label === b[i].label && item.kind === b[i].kind && item.goal === b[i].goal,
  );
}

/** Shuffles so the result reads differently from the input whenever any order can. */
function reordered(original: DraftSquare[]): DraftSquare[] {
  const result = shuffled(original);
  // Rotating only matches the original again if every square is identical.
  return sameContents(original, result) ? [...result.slice(1), ...result.slice(0, 1)] : result;
}

/**
 * Builds a friend's own copy of a card: the same squares reshuffled around an
 * unmoved center. Hidden squares come through blank, and since a finished card
 * can't have blank squares, any hidden square makes the copy a draft. Safe to
 * call with an unredacted card.
 */
export function buildCardCopy(
  source: Pick<Card, "name" | "gridSize" | "hasFreeSpace" | "squares">,
): CardCopy {
  const { name, gridSize, hasFreeSpace } = source;
  const center = source.squares.find((s) => s.isFreeSpace || s.isCustomFreeSpace);
  const others = source.squares.filter((s) => s !== center).sort((a, b) => a.position - b.position);
  const contents = reordered(others.map(toContents));

  if (source.squares.some((s) => s.hiddenFromFriends)) {
    return {
      kind: "draft",
      fields: {
        name,
        gridSize,
        hasFreeSpace,
        layout: "RANDOM",
        visibleToFriends: true,
        customFreeSpaceLabel: center?.isCustomFreeSpace ? toContents(center).label : null,
        customFreeSpaceHiddenFromFriends: false,
        squares: contents,
      },
    };
  }

  const squares: Square[] = contents.map((item, index) => ({
    id: `sq-${index}`,
    position: others[index].position,
    ...item,
    isFreeSpace: false,
  }));
  if (center) {
    squares.push({
      id: "free-space",
      position: center.position,
      ...toContents(center),
      isFreeSpace: center.isFreeSpace,
      ...(center.isCustomFreeSpace && { isCustomFreeSpace: true }),
    });
  }

  return {
    kind: "card",
    fields: { name, gridSize, hasFreeSpace, layout: "RANDOM", visibleToFriends: true, squares },
  };
}
