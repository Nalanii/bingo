"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUserCheckingRevocation } from "@/lib/auth";
import { deleteCardInvite } from "@/lib/firestore/card-invites";
import {
  acceptCardInvite as acceptInvite,
  type AcceptInviteOutcome,
} from "@/lib/firestore/card-sharing";
import { isDocId } from "@/lib/firestore/shared";

// Success is expressed by `redirect()` throwing, not by a return value.
export type InviteActionResult = { ok: false; error: string } | void;

export type DeclineInviteResult = { ok: true } | { ok: false; error: string };

const SIGNED_OUT_ERROR = "You need to sign in to do that.";
const GONE_ERROR = "This invitation is no longer available.";

/** Accepts an invitation and opens the new copy: play view, or the builder for a draft. */
export async function acceptCardInvite(cardId: string): Promise<InviteActionResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGNED_OUT_ERROR };
  }
  if (!isDocId(cardId)) {
    return { ok: false, error: GONE_ERROR };
  }

  let outcome: AcceptInviteOutcome;
  try {
    outcome = await acceptInvite(user.uid, cardId);
  } catch (error) {
    console.error("acceptCardInvite: failed to accept invitation", error);
    return { ok: false, error: "Something went wrong adding this card. Try again." };
  }

  // The invitation is gone whatever the outcome, so back navigation mustn't show it again.
  revalidatePath("/dashboard");

  if (outcome.status === "no-invite") {
    return { ok: false, error: GONE_ERROR };
  }
  if (outcome.status === "unavailable") {
    redirect("/dashboard?inviteGone=1");
  }
  redirect(`/dashboard/cards/${outcome.cardId}/${outcome.isDraft ? "draft" : "play"}`);
}

/** Declines the current user's invitation to copy a card. */
export async function declineCardInvite(cardId: string): Promise<DeclineInviteResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: SIGNED_OUT_ERROR };
  }
  if (!isDocId(cardId)) {
    return { ok: false, error: GONE_ERROR };
  }

  try {
    await deleteCardInvite(user.uid, cardId);
  } catch (error) {
    console.error("declineCardInvite: failed to delete invitation", error);
    return { ok: false, error: "Something went wrong declining the invitation. Try again." };
  }

  revalidatePath("/dashboard");
  return { ok: true };
}
