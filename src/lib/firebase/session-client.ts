import type { User } from "firebase/auth";

/**
 * What `establishServerSession` did: either the user is signed in (the
 * session cookie is set), or there's no Bingoal account for them yet and the
 * caller must ask before creating one. `email` is the address the new account
 * would be for, as the server read it from the ID token.
 */
export type ServerSessionResult =
  { status: "signedIn" } | { status: "needsAccount"; email: string | null };

/**
 * Exchanges a signed-in Firebase user's ID token for the server session cookie.
 * Pass `createAccount: true` only once the user has confirmed they want a new
 * account; without it, a user with no profile gets `needsAccount` back and
 * nothing is created.
 */
export async function establishServerSession(
  user: User,
  { createAccount = false }: { createAccount?: boolean } = {},
): Promise<ServerSessionResult> {
  const idToken = await user.getIdToken();

  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createAccount ? { idToken, createAccount: true } : { idToken }),
  });

  if (!response.ok) {
    throw new Error("Failed to establish session");
  }

  const body = (await response.json().catch(() => null)) as {
    needsAccount?: unknown;
    email?: unknown;
  } | null;
  if (body?.needsAccount === true) {
    return {
      status: "needsAccount",
      email: typeof body.email === "string" ? body.email : null,
    };
  }
  return { status: "signedIn" };
}
