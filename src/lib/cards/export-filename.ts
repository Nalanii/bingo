/**
 * Download filename for one exported page. Client-safe (no node imports) so
 * the export page can use it directly.
 */
export function exportFileName(cardName: string, pageIndex: number): string {
  const slug = cardName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "bingo-card"}-${pageIndex + 1}.png`;
}
