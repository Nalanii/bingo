import { db } from "@/lib/firebase/admin";
import { getCompletions } from "@/lib/firestore/completions";
import { deleteAllCompletionPhotos } from "@/lib/firebase/storage";

export type SquareKind = "CHECK" | "COUNTER";
export type CardLayout = "RANDOM" | "SET";

export interface Square {
  id: string;
  position: number;
  label: string;
  kind: SquareKind;
  goal: number;
  isFreeSpace: boolean;
  /**
   * The user-written center square on a card with a free space. It is a regular
   * CHECK square (not auto-done); missing means a standard square or free space.
   */
  isCustomFreeSpace?: boolean;
}

export interface Card {
  id: string;
  ownerId: string;
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares: Square[];
  /** Whether the owner's friends can see this card. Cards saved before the setting existed default to visible. */
  visibleToFriends: boolean;
}

export interface CardSummary {
  id: string;
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares: Square[];
  visibleToFriends: boolean;
}

export interface CreateCardInput {
  ownerId: string;
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares: Square[];
  visibleToFriends: boolean;
}

export interface UpdateCardInput {
  name: string;
  layout: CardLayout;
  squares: Square[];
  visibleToFriends: boolean;
}

interface StoredCardFields {
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares?: Square[];
  visibleToFriends?: boolean;
}

/** Maps a stored card's fields to its summary, filling in defaults for fields older docs lack. */
function toCardSummary(id: string, data: StoredCardFields): CardSummary {
  return {
    id,
    name: data.name,
    gridSize: data.gridSize,
    hasFreeSpace: data.hasFreeSpace,
    layout: data.layout,
    squares: data.squares ?? [],
    // Missing on cards created before the setting existed: those stay visible.
    visibleToFriends: data.visibleToFriends !== false,
  };
}

/** Creates a new card doc and returns its generated id. */
export async function createCard(input: CreateCardInput): Promise<string> {
  const now = new Date();
  const ref = db.collection("cards").doc();

  await ref.set({
    ownerId: input.ownerId,
    name: input.name,
    gridSize: input.gridSize,
    hasFreeSpace: input.hasFreeSpace,
    layout: input.layout,
    squares: input.squares,
    visibleToFriends: input.visibleToFriends,
    createdAt: now,
    updatedAt: now,
  });

  return ref.id;
}

/** Fetches a full card doc by id, or null if it doesn't exist. */
export async function getCard(cardId: string): Promise<Card | null> {
  const doc = await db.collection("cards").doc(cardId).get();
  if (!doc.exists) return null;

  const data = doc.data() as StoredCardFields & { ownerId: string };
  return { ...toCardSummary(doc.id, data), ownerId: data.ownerId };
}

/** Updates a card's editable fields (name, layout, squares, friend visibility) and bumps updatedAt. */
export async function updateCard(cardId: string, input: UpdateCardInput): Promise<void> {
  await db.collection("cards").doc(cardId).update({
    name: input.name,
    layout: input.layout,
    squares: input.squares,
    visibleToFriends: input.visibleToFriends,
    updatedAt: new Date(),
  });
}

/** Firestore rejects a write batch with more than this many operations. */
export const FIRESTORE_BATCH_LIMIT = 500;

/**
 * Deletes a card doc along with its completions subcollection, since Firestore
 * doesn't cascade-delete subcollections on its own. The card's whole
 * completion-photo folder in Storage is deleted first — including any file no
 * completion references any more — so nothing leaks once the docs are gone.
 * Completion docs are then deleted in batches of at most
 * `FIRESTORE_BATCH_LIMIT`, and the card doc goes last, only once every batch
 * has committed, so a rerun after a partial failure simply finishes the job.
 */
export async function deleteCard(cardId: string): Promise<void> {
  const completions = await getCompletions(cardId);

  await deleteAllCompletionPhotos(cardId);

  const cardRef = db.collection("cards").doc(cardId);
  for (let start = 0; start < completions.length; start += FIRESTORE_BATCH_LIMIT) {
    const batch = db.batch();
    completions
      .slice(start, start + FIRESTORE_BATCH_LIMIT)
      .forEach((completion) => batch.delete(cardRef.collection("completions").doc(completion.id)));
    await batch.commit();
  }

  await cardRef.delete();
}

/** Lists a user's cards, newest-updated first, with each card's square count. */
export async function listCardsByOwner(ownerId: string): Promise<CardSummary[]> {
  // Requires a Firestore composite index on cards (ownerId ASC, updatedAt DESC); see firestore.indexes.json.
  const snapshot = await db
    .collection("cards")
    .where("ownerId", "==", ownerId)
    .orderBy("updatedAt", "desc")
    .get();

  return snapshot.docs.map((doc) => toCardSummary(doc.id, doc.data() as StoredCardFields));
}
