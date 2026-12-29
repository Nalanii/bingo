import {
  FieldValue,
  type DocumentSnapshot,
  type Timestamp,
  type Transaction,
} from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";
import { deleteInvitesForCard } from "@/lib/firestore/card-invites";
import { getCompletions } from "@/lib/firestore/completions";
import { listFriendUids } from "@/lib/firestore/friends";
import { FIRESTORE_BATCH_LIMIT } from "@/lib/firestore/shared";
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
  /** The owner keeps this square's label and completion details from friends; missing means visible. */
  hiddenFromFriends?: boolean;
  /**
   * View-only marker on a square whose label was stripped for a friend (see
   * `redactCardForFriend`). Never stored.
   */
  isRedacted?: boolean;
}

export type CardStatus = "DRAFT" | "ACTIVE";

/** A square as the user typed it into a draft: entry order, no grid position yet. */
export interface DraftSquare {
  label: string;
  kind: SquareKind;
  goal: number;
  hiddenFromFriends?: boolean;
}

/** The editable contents of a draft. */
export interface DraftFields {
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  visibleToFriends: boolean;
  /** Center-square text when the custom free space is on (may be ""), else null. */
  customFreeSpaceLabel: string | null;
  /** Whether the custom center square is hidden from friends; missing means visible. */
  customFreeSpaceHiddenFromFriends?: boolean;
  squares: DraftSquare[];
}

export interface DraftCard extends DraftFields {
  id: string;
  ownerId: string;
}

export interface DraftSummary extends DraftFields {
  id: string;
}

export interface Card {
  id: string;
  ownerId: string;
  /** Missing on cards saved before drafts existed: those are ACTIVE. */
  status: CardStatus;
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares: Square[];
  /** Whether the owner's friends can see this card. Cards saved before the setting existed default to visible. */
  visibleToFriends: boolean;
  /** When the owner archived the card; null (or missing on older docs) means not archived. */
  archivedAt: Date | null;
}

export interface CardSummary {
  id: string;
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
  layout: CardLayout;
  squares: Square[];
  visibleToFriends: boolean;
  /** When the owner archived the card; null (or missing on older docs) means not archived. */
  archivedAt: Date | null;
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

export interface PublishDraftInput {
  name: string;
  gridSize: number;
  hasFreeSpace: boolean;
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
  status?: CardStatus;
  draftSquares?: DraftSquare[];
  customFreeSpaceLabel?: string | null;
  customFreeSpaceHiddenFromFriends?: boolean;
  archivedAt?: Timestamp | null;
}

/** The draft-editable fields as stored on the card doc (squares live under `draftSquares`). */
function draftFieldsToStored(fields: DraftFields) {
  return {
    name: fields.name,
    gridSize: fields.gridSize,
    hasFreeSpace: fields.hasFreeSpace,
    layout: fields.layout,
    visibleToFriends: fields.visibleToFriends,
    customFreeSpaceLabel: fields.customFreeSpaceLabel,
    // Always written: an update leaves omitted fields alone, so unhiding needs an explicit false.
    customFreeSpaceHiddenFromFriends: fields.customFreeSpaceHiddenFromFriends === true,
    draftSquares: fields.squares,
  };
}

/** Maps a stored draft's fields to its summary, filling in defaults. */
function toDraftSummary(id: string, data: StoredCardFields): DraftSummary {
  return {
    id,
    name: data.name,
    gridSize: data.gridSize,
    hasFreeSpace: data.hasFreeSpace,
    layout: data.layout,
    visibleToFriends: data.visibleToFriends !== false,
    customFreeSpaceLabel: data.customFreeSpaceLabel ?? null,
    customFreeSpaceHiddenFromFriends: data.customFreeSpaceHiddenFromFriends === true,
    squares: data.draftSquares ?? [],
  };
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
    archivedAt: data.archivedAt ? data.archivedAt.toDate() : null,
  };
}

/** Creates a new card doc and returns its generated id. With a transaction, the write joins it. */
export async function createCard(
  input: CreateCardInput,
  transaction?: Transaction,
): Promise<string> {
  const now = new Date();
  const ref = db.collection("cards").doc();

  const data = {
    ownerId: input.ownerId,
    name: input.name,
    gridSize: input.gridSize,
    hasFreeSpace: input.hasFreeSpace,
    layout: input.layout,
    squares: input.squares,
    visibleToFriends: input.visibleToFriends,
    createdAt: now,
    updatedAt: now,
  };
  if (transaction) transaction.create(ref, data);
  else await ref.set(data);

  return ref.id;
}

/** Maps a card doc snapshot to a `Card`, or null if the doc doesn't exist. */
export function toCard(doc: DocumentSnapshot): Card | null {
  if (!doc.exists) return null;

  const data = doc.data() as StoredCardFields & { ownerId: string };
  return {
    ...toCardSummary(doc.id, data),
    ownerId: data.ownerId,
    status: data.status === "DRAFT" ? "DRAFT" : "ACTIVE",
  };
}

/** Fetches a full card doc by id, or null if it doesn't exist. */
export async function getCard(cardId: string): Promise<Card | null> {
  return toCard(await db.collection("cards").doc(cardId).get());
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

export { FIRESTORE_BATCH_LIMIT };

/**
 * Deletes a card doc along with its completions subcollection, since Firestore
 * doesn't cascade-delete subcollections on its own. The card's whole
 * completion-photo folder in Storage is deleted first — including any file no
 * completion references any more — so nothing leaks once the docs are gone.
 * Completion docs are then deleted in batches of at most
 * `FIRESTORE_BATCH_LIMIT`, then the pending invitations to copy the card are
 * removed. The card doc goes last, only once all of that has committed, so a
 * rerun after a partial failure simply finishes the job.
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

  const card = await cardRef.get();
  if (card.exists) {
    const { ownerId } = card.data() as { ownerId: string };
    await deleteInvitesForCard(cardId, await listFriendUids(ownerId));
  }

  await cardRef.delete();
}

/** Creates a new draft card doc and returns its generated id. With a transaction, the write joins it. */
export async function createDraft(
  ownerId: string,
  fields: DraftFields,
  transaction?: Transaction,
): Promise<string> {
  const now = new Date();
  const ref = db.collection("cards").doc();

  const data = {
    ownerId,
    status: "DRAFT",
    ...draftFieldsToStored(fields),
    squares: [],
    createdAt: now,
    updatedAt: now,
  };
  if (transaction) transaction.create(ref, data);
  else await ref.set(data);

  return ref.id;
}

/** Thrown when a draft write finds the doc missing, already published, or owned by someone else. */
export class DraftNotFoundError extends Error {
  constructor() {
    super("Draft not found.");
    this.name = "DraftNotFoundError";
  }
}

/**
 * Applies `fields` to the card doc only while it is still a draft owned by
 * `ownerId`, checked and written in one transaction so a concurrent publish or
 * delete can't be overwritten.
 */
async function writeToOwnedDraft(
  cardId: string,
  ownerId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const ref = db.collection("cards").doc(cardId);
  await db.runTransaction(async (transaction) => {
    const doc = await transaction.get(ref);
    const data = doc.exists ? (doc.data() as StoredCardFields & { ownerId: string }) : null;
    if (!data || data.status !== "DRAFT" || data.ownerId !== ownerId) {
      throw new DraftNotFoundError();
    }
    transaction.update(ref, fields);
  });
}

/** Overwrites a draft's editable fields and bumps updatedAt. Throws DraftNotFoundError if it's no longer the owner's draft. */
export async function updateDraft(
  cardId: string,
  ownerId: string,
  fields: DraftFields,
): Promise<void> {
  await writeToOwnedDraft(cardId, ownerId, {
    ...draftFieldsToStored(fields),
    updatedAt: new Date(),
  });
}

/** Fetches a draft by id, or null if the doc is missing or isn't a draft. */
export async function getDraft(cardId: string): Promise<DraftCard | null> {
  const doc = await db.collection("cards").doc(cardId).get();
  if (!doc.exists) return null;

  const data = doc.data() as StoredCardFields & { ownerId: string };
  if (data.status !== "DRAFT") return null;

  return { ...toDraftSummary(doc.id, data), ownerId: data.ownerId };
}

/** Turns a draft into a regular card: sets the final squares and drops the draft-only fields. */
export async function publishDraft(
  cardId: string,
  ownerId: string,
  input: PublishDraftInput,
): Promise<void> {
  await writeToOwnedDraft(cardId, ownerId, {
    status: "ACTIVE",
    name: input.name,
    gridSize: input.gridSize,
    hasFreeSpace: input.hasFreeSpace,
    layout: input.layout,
    squares: input.squares,
    visibleToFriends: input.visibleToFriends,
    draftSquares: FieldValue.delete(),
    customFreeSpaceLabel: FieldValue.delete(),
    customFreeSpaceHiddenFromFriends: FieldValue.delete(),
    updatedAt: new Date(),
  });
}

/** Thrown when an archive/unarchive finds the card missing, a draft, or owned by someone else. */
export class CardNotFoundError extends Error {
  constructor() {
    super("Card not found.");
    this.name = "CardNotFoundError";
  }
}

/**
 * Sets `archivedAt` on a published card owned by `ownerId`, checked and written
 * in one transaction. Archiving an already archived card writes nothing. Never
 * touches updatedAt, so the card keeps its place in the active list.
 */
async function setArchivedAt(cardId: string, ownerId: string, archive: boolean): Promise<void> {
  const ref = db.collection("cards").doc(cardId);
  await db.runTransaction(async (transaction) => {
    const doc = await transaction.get(ref);
    const data = doc.exists ? (doc.data() as StoredCardFields & { ownerId: string }) : null;
    if (!data || data.status === "DRAFT" || data.ownerId !== ownerId) {
      throw new CardNotFoundError();
    }
    // Already archived: keep the original archive time.
    if (archive && data.archivedAt) return;
    transaction.update(ref, { archivedAt: archive ? new Date() : null });
  });
}

/** Archives a published card the owner owns: sets archivedAt to now. Already archived: left unchanged. Does not bump updatedAt. */
export async function archiveCard(cardId: string, ownerId: string): Promise<void> {
  await setArchivedAt(cardId, ownerId, true);
}

/** Unarchives a card the owner owns: sets archivedAt back to null. Does not bump updatedAt. */
export async function unarchiveCard(cardId: string, ownerId: string): Promise<void> {
  await setArchivedAt(cardId, ownerId, false);
}

/**
 * Lists a user's cards and drafts, each newest-updated first. The split happens
 * in memory: a Firestore `!=` query would skip older docs that have no status field.
 */
export async function listCardsAndDraftsByOwner(
  ownerId: string,
): Promise<{ cards: CardSummary[]; drafts: DraftSummary[] }> {
  // Requires a Firestore composite index on cards (ownerId ASC, updatedAt DESC); see firestore.indexes.json.
  const snapshot = await db
    .collection("cards")
    .where("ownerId", "==", ownerId)
    .orderBy("updatedAt", "desc")
    .get();

  const cards: CardSummary[] = [];
  const drafts: DraftSummary[] = [];
  for (const doc of snapshot.docs) {
    const data = doc.data() as StoredCardFields;
    if (data.status === "DRAFT") drafts.push(toDraftSummary(doc.id, data));
    else cards.push(toCardSummary(doc.id, data));
  }
  return { cards, drafts };
}

/** Lists a user's active cards (drafts excluded), newest-updated first. */
export async function listCardsByOwner(ownerId: string): Promise<CardSummary[]> {
  return (await listCardsAndDraftsByOwner(ownerId)).cards;
}
