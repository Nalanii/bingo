// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import { CardThumbnail } from "./card-thumbnail";

const PATTERN = /repeating-linear-gradient/;

const redacted = (id: string, position: number, goal = 1): Square => ({
  id,
  position,
  label: "",
  kind: goal > 1 ? "COUNTER" : "CHECK",
  goal,
  isFreeSpace: false,
  hiddenFromFriends: true,
  isRedacted: true,
});

function renderTiles(squares: Square[], counts: Record<string, number>) {
  const { container } = render(<CardThumbnail gridSize={2} squares={squares} counts={counts} />);
  return Array.from(container.firstElementChild!.children);
}

describe("CardThumbnail", () => {
  it("patterns redacted squares and keeps their progress color", () => {
    const tiles = renderTiles(
      [redacted("done", 0), redacted("partial", 1, 3), redacted("todo", 2)],
      { done: 1, partial: 1 },
    );

    expect(tiles[0]).toHaveClass("bg-success");
    expect(tiles[1]).toHaveClass("bg-success/40");
    expect(tiles[2]).toHaveClass("bg-primary/15");
    for (const tile of tiles.slice(0, 3)) expect(tile.className).toMatch(PATTERN);
  });

  it("leaves other squares plain, including the owner's own hidden ones", () => {
    const plain: Square = {
      id: "plain",
      position: 0,
      label: "Read a book",
      kind: "CHECK",
      goal: 1,
      isFreeSpace: false,
    };
    const tiles = renderTiles(
      [plain, { ...plain, id: "own", position: 1, hiddenFromFriends: true }],
      { plain: 1 },
    );

    for (const tile of tiles) expect(tile.className).not.toMatch(PATTERN);
    expect(tiles[0].className).toBe("rounded-[2px] bg-success");
  });
});
