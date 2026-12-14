"use server";

import { revalidatePath } from "next/cache";
import { getUserCheckingRevocation } from "@/lib/auth";
import { normalizeFriendCode } from "@/lib/friends/code";
import {
  addFriendship,
  areFriends,
  getUidForFriendCode,
  removeFriendship,
} from "@/lib/firestore/friends";

export type AddFriendResult =
  { ok: true; friendUid: string; alreadyFriends: boolean } | { ok: false; error: string };

export type RemoveFriendResult = { ok: true } | { ok: false; error: string };

/**
 * Adds the owner of a friend code as a friend of the current user — and the
 * current user as theirs, since friendships are mutual with no accept step.
 * Adding someone you're already friends with succeeds without changing
 * anything, so a double-tap or a reused invite link is harmless.
 */
export async function addFriend(rawCode: string): Promise<AddFriendResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: "You need to sign in to add a friend." };
  }

  const code = normalizeFriendCode(rawCode);
  if (!code) {
    return { ok: false, error: "That code doesn't look quite right." };
  }

  try {
    const friendUid = await getUidForFriendCode(code);
    if (!friendUid) {
      return { ok: false, error: "No one has that code. Double-check it?" };
    }
    if (friendUid === user.uid) {
      return { ok: false, error: "That's your own code! Share it with a friend instead." };
    }

    const added = await addFriendship(user.uid, friendUid);
    revalidatePath("/dashboard/friends");
    return { ok: true, friendUid, alreadyFriends: !added };
  } catch (error) {
    console.error("addFriend: failed to add friend", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Ends a friendship on both sides; neither person sees the other's cards afterward. */
export async function removeFriend(friendUid: string): Promise<RemoveFriendResult> {
  const user = await getUserCheckingRevocation();
  if (!user) {
    return { ok: false, error: "You need to sign in to do that." };
  }

  try {
    if (!(await areFriends(user.uid, friendUid))) {
      return { ok: false, error: "You're not friends with them." };
    }

    await removeFriendship(user.uid, friendUid);
    revalidatePath("/dashboard/friends");
    return { ok: true };
  } catch (error) {
    console.error("removeFriend: failed to remove friend", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
