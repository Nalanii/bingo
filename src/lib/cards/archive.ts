import type { Card } from "@/lib/firestore/cards";

/**
 * The archive field a card needs for these helpers. `archivedAt` is optional
 * here so a card missing the field entirely is treated as not archived.
 */
type ArchivableCard = { archivedAt?: Card["archivedAt"] };

/**
 * Whether a card is archived (view only). The one place this rule lives; #24
 * will add deadlines here. A missing or null `archivedAt` means not archived.
 */
export function isCardArchived<T extends ArchivableCard>(
  card: T,
): card is T & { archivedAt: Date } {
  return card.archivedAt != null;
}

/**
 * Splits cards into active (input order kept) and archived (most recently
 * archived first).
 */
export function splitArchivedCards<T extends ArchivableCard>(
  cards: T[],
): { active: T[]; archived: T[] } {
  const active = cards.filter((card) => !isCardArchived(card));
  const archived = cards
    .filter(isCardArchived)
    .sort((a, b) => b.archivedAt.getTime() - a.archivedAt.getTime());
  return { active, archived };
}
