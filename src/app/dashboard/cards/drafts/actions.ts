"use server";

import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import { getOwnedDraft } from "@/lib/cards/access";
import { STALE_DRAFT_ERROR } from "@/lib/cards/drafts";
import {
  createDraft,
  deleteCard,
  DraftNotFoundError,
  type DraftFields,
  publishDraft as publishDraftDoc,
  updateDraft,
} from "@/lib/firestore/cards";
import type { PositionedSquareDraft } from "../_builder/positions";
import type { CardSettings, SaveCardResult, SquareDraft } from "../_builder/types";
import { validateDraft, validateFinishedCard } from "../_builder/validate-card";

/** Creates (draftId null) or updates a draft for the current user, then returns to the dashboard. */
export async function saveDraft(
  draftId: string | null,
  settings: CardSettings,
  squares: SquareDraft[],
): Promise<SaveCardResult> {
  let write: (fields: DraftFields) => Promise<unknown>;
  if (draftId === null) {
    const user = await getUserCheckingRevocation();
    if (!user) {
      return { ok: false, error: "You need to sign in to save a draft." };
    }
    write = (fields) => createDraft(user.uid, fields);
  } else {
    const owned = await getOwnedDraft(draftId);
    if (!owned.ok) {
      return owned;
    }
    write = (fields) => updateDraft(draftId, owned.draft.ownerId, fields);
  }

  const validated = validateDraft(settings, squares);
  if (!validated.ok) {
    return validated;
  }

  try {
    await write(validated.fields);
  } catch (error) {
    if (error instanceof DraftNotFoundError) {
      return { ok: false, error: STALE_DRAFT_ERROR };
    }
    console.error("saveDraft: failed to save draft", error);
    return { ok: false, error: "Something went wrong saving your draft. Try again." };
  }

  redirect("/dashboard?draftSaved=1");
}

/** Publishes a draft: full validation, positions as assigned in the builder, status flips to ACTIVE. */
export async function publishDraft(
  draftId: string,
  settings: CardSettings,
  squares: PositionedSquareDraft[],
): Promise<SaveCardResult> {
  const owned = await getOwnedDraft(draftId);
  if (!owned.ok) {
    return owned;
  }

  const validated = validateFinishedCard(settings, squares);
  if (!validated.ok) {
    return validated;
  }

  try {
    await publishDraftDoc(draftId, owned.draft.ownerId, validated.card);
  } catch (error) {
    if (error instanceof DraftNotFoundError) {
      return { ok: false, error: STALE_DRAFT_ERROR };
    }
    console.error("publishDraft: failed to publish draft", error);
    return { ok: false, error: "Something went wrong publishing your card. Try again." };
  }

  redirect("/dashboard");
}

/** Deletes a draft the current user owns. */
export async function deleteDraft(draftId: string): Promise<SaveCardResult> {
  const owned = await getOwnedDraft(draftId);
  if (!owned.ok) {
    return owned;
  }

  try {
    await deleteCard(draftId);
  } catch (error) {
    console.error("deleteDraft: failed to delete draft", error);
    return { ok: false, error: "Something went wrong deleting your draft. Try again." };
  }

  redirect("/dashboard");
}
