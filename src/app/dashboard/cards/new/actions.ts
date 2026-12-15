"use server";

import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import { createCard } from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../_builder/positions";
import type { CardSettings, SaveCardResult } from "../_builder/types";
import { validateFinishedCard } from "../_builder/validate-card";

/** Validates a builder draft and persists it as a new card for the current user. */
export async function saveCard(
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): Promise<SaveCardResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: "You need to sign in to save a card." };
  }

  const validated = validateFinishedCard(settings, squares);
  if (!validated.ok) {
    return validated;
  }

  try {
    await createCard({ ownerId: user.uid, ...validated.card });
  } catch (error) {
    console.error("saveCard: failed to create card", error);
    return { ok: false, error: "Something went wrong saving your card. Try again." };
  }

  redirect("/dashboard");
}
