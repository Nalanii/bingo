import type { User } from "firebase/auth";

/** Exchanges a signed-in Firebase user's ID token for the server session cookie. */
export async function establishServerSession(user: User): Promise<void> {
  const idToken = await user.getIdToken();

  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });

  if (!response.ok) {
    throw new Error("Failed to establish session");
  }
}
