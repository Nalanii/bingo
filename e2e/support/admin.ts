import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import type { Square } from "@/lib/firestore/cards";
import { E2E_USER_ID, requireEmulatorProject } from "./emulators";

// Checked before the SDK is set up, so nothing here can write to a real
// project. No credentials: the emulators don't need any.
const projectId = requireEmulatorProject();
const app = getApps()[0] ?? initializeApp({ projectId });

export const emulatorAuth = getAuth(app);
const db = getFirestore(app);

export interface SeededCard {
  id: string;
  name: string;
}

/**
 * Writes a published 3x3 card of check squares for the signed-in user, with
 * one completion (and its note) on the first square. The id is always new:
 * the app caches completion counts by card id, so a reused one could show
 * another test's counts.
 */
export async function seedCard({
  name,
  labels,
  completedNote,
}: {
  name: string;
  /** Nine labels, in grid order. */
  labels: string[];
  completedNote: string;
}): Promise<SeededCard> {
  const now = new Date();
  const squares: Square[] = labels.map((label, position) => ({
    id: `square-${position}`,
    position,
    label,
    kind: "CHECK",
    goal: 1,
    isFreeSpace: false,
  }));

  const ref = db.collection("cards").doc();
  await ref.set({
    ownerId: E2E_USER_ID,
    name,
    gridSize: 3,
    hasFreeSpace: false,
    layout: "SET",
    squares,
    visibleToFriends: true,
    createdAt: now,
    updatedAt: now,
  });
  await ref.collection("completions").add({
    squareId: squares[0].id,
    completedAt: now,
    loggedAt: now,
    note: completedNote,
  });

  return { id: ref.id, name };
}

/** Removes a seeded card and its completions. */
export async function removeCard(cardId: string): Promise<void> {
  await db.recursiveDelete(db.collection("cards").doc(cardId));
}
