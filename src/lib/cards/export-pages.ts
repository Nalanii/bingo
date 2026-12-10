import { createHash } from "node:crypto";
import type { Card, Square } from "@/lib/firestore/cards";
import type { Completion } from "@/lib/firestore/completions";
import { getFootnoteBlockCandidates, type FootnoteBlockCandidate } from "./export-footnotes";

/**
 * Pure paging logic for the square-page card export: the board is page 1,
 * followed by one page per footnote (split into "(cont.)" parts when it has
 * more than `EXPORT_FOOTNOTE_PAGE_SIZE` entries). Shared by the image route
 * and the export page. See
 * docs/superpowers/specs/2026-12-02-export-image-square-pages-design.md.
 */

/** Width and height (px) of every exported page. */
export const EXPORT_CANVAS = 1080;
/**
 * Maximum number of entries on one footnote page. A footnote's entries are
 * split evenly across the fewest pages that fit them, so no part exceeds this.
 */
export const EXPORT_FOOTNOTE_PAGE_SIZE = 9;

/**
 * Version of the export's rendering code. Bump whenever the export layout or
 * styling changes so cached images from the old rendering are not reused; it is
 * part of the hash in `computeExportVersion`.
 */
export const EXPORT_RENDER_VERSION = 4;

export type ExportPage =
  | { kind: "board" }
  | {
      kind: "footnote";
      number: number;
      squareId: string;
      label: string;
      completions: Completion[];
      /** 1-based part index within this footnote. */
      part: number;
      partCount: number;
    };

/** The board's position-ordered slots, with `undefined` for empty positions. */
export function boardSlots(card: Pick<Card, "gridSize" | "squares">): (Square | undefined)[] {
  const squaresByPosition = new Map(card.squares.map((square) => [square.position, square]));
  return Array.from({ length: card.gridSize * card.gridSize }, (_, position) =>
    squaresByPosition.get(position),
  );
}

/**
 * The board page followed by each candidate's footnote pages (numbered 1..N in candidate order).
 * Each footnote takes the fewest pages that fit it, with its entries spread evenly across them
 * (earlier parts get the extra entry when it doesn't divide evenly).
 */
export function buildExportPages(candidates: FootnoteBlockCandidate[]): ExportPage[] {
  const pages: ExportPage[] = [{ kind: "board" }];
  candidates.forEach(({ square, completions }, index) => {
    const partCount = Math.ceil(completions.length / EXPORT_FOOTNOTE_PAGE_SIZE);
    const baseSize = Math.floor(completions.length / partCount);
    const extra = completions.length % partCount;
    let start = 0;
    for (let part = 1; part <= partCount; part++) {
      const size = baseSize + (part <= extra ? 1 : 0);
      pages.push({
        kind: "footnote",
        number: index + 1,
        squareId: square.id,
        label: square.label,
        completions: completions.slice(start, start + size),
        part,
        partCount,
      });
      start += size;
    }
  });
  return pages;
}

/** Maps each footnoted square's id to its footnote number, for the board's corner badge. */
export function footnoteNumberBySquareId(pages: ExportPage[]): Record<string, number> {
  const numbers: Record<string, number> = {};
  for (const page of pages) {
    if (page.kind === "footnote") numbers[page.squareId] = page.number;
  }
  return numbers;
}

/** Columns used to lay out a footnote page's entries. */
export function footnoteGridColumns(count: number): 1 | 2 | 3 {
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  return 3;
}

/** Short fingerprint of everything that affects the rendered export, for cache-busting. */
export function computeExportVersion(
  card: Pick<Card, "name" | "gridSize" | "squares">,
  completions: Completion[],
): string {
  const sorted = [...completions].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const payload = JSON.stringify({
    renderVersion: EXPORT_RENDER_VERSION,
    name: card.name,
    gridSize: card.gridSize,
    squares: card.squares,
    completions: sorted.map((c) => ({
      id: c.id,
      squareId: c.squareId,
      completedAt: c.completedAt ? c.completedAt.toISOString() : null,
      note: c.note,
      photoPath: c.photoPath,
    })),
  });
  return createHash("sha1").update(payload).digest("hex").slice(0, 12);
}

/**
 * Cache-Control for an export page response. Only a render whose client-sent
 * `v` matches the server's own version, and that had no degraded photos, may be
 * cached (for a day); anything else must not be stored under that URL.
 */
export function exportCacheControl(
  clientVersion: string | null,
  serverVersion: string,
  photoFailed: boolean,
): string {
  return clientVersion === serverVersion && !photoFailed
    ? "private, max-age=86400"
    : "private, no-store";
}

/** Plans the pages for a card's export, plus a version string identifying its content. */
export function planExport(
  card: Pick<Card, "name" | "gridSize" | "squares">,
  completions: Completion[],
  includeNotes: boolean,
): { pages: ExportPage[]; version: string } {
  const completionsBySquareId: Record<string, Completion[]> = {};
  for (const completion of completions) {
    (completionsBySquareId[completion.squareId] ??= []).push(completion);
  }
  const candidates = includeNotes
    ? getFootnoteBlockCandidates(boardSlots(card), completionsBySquareId)
    : [];
  return { pages: buildExportPages(candidates), version: computeExportVersion(card, completions) };
}

/** Parses the `?page=` query param into a 0-based page index; `null` when invalid. */
export function parsePageParam(raw: string | null, pageCount: number): number | null {
  if (raw === null) return 0;
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return value < pageCount ? value : null;
}

/** Human-readable label for a page, used for tabs/alt text. */
export function exportPageLabel(page: ExportPage): string {
  if (page.kind === "board") return "Board";
  return `Note ${page.number}: ${page.label}${page.part > 1 ? " (cont.)" : ""}`;
}
