"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DELETE_CONFIRMATION_WORD } from "@/lib/account-deletion";
import { SESSION_COOKIE_NAME, getUserCheckingRevocation } from "@/lib/auth";
import { deleteAccount } from "@/lib/firestore/account";
import { isRecentSignIn } from "@/lib/recent-sign-in";

/** Why a delete attempt stopped. On success the action redirects instead of returning. */
export type DeleteAccountResult = { ok: false; needsReauth: boolean; error: string };

/**
 * Permanently deletes the current user's account and data. Requires the typed
 * confirmation word and a recent sign-in. On success it clears the session
 * cookie and redirects to `/?deleted=1`, where the landing page signs the
 * Firebase client SDK out.
 */
export async function deleteAccountAction(confirmation: string): Promise<DeleteAccountResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    // Also reached on a retry after an earlier run revoked the session but
    // failed before deleting the Auth user: a fresh sign-in lets it finish.
    return { ok: false, needsReauth: true, error: "Sign in again to delete your account." };
  }

  if (typeof confirmation !== "string" || confirmation.trim() !== DELETE_CONFIRMATION_WORD) {
    return { ok: false, needsReauth: false, error: `Type ${DELETE_CONFIRMATION_WORD} to confirm.` };
  }

  if (!isRecentSignIn(user.authTime, Date.now())) {
    return {
      ok: false,
      needsReauth: true,
      error: "For your safety, sign in again to delete your account.",
    };
  }

  try {
    await deleteAccount(user.uid);
  } catch (error) {
    // Keep the session cookie so the user can retry.
    console.error("deleteAccountAction: failed to delete account", error);
    return {
      ok: false,
      needsReauth: false,
      error:
        "We couldn't finish deleting your account. Try again — anything already removed stays removed.",
    };
  }

  (await cookies()).delete(SESSION_COOKIE_NAME);
  revalidatePath("/", "layout");
  // Outside the try/catch: redirect() throws to hand control to Next.
  redirect("/?deleted=1");
}
