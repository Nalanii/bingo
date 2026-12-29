import { randomUUID } from "node:crypto";
import { test as setup, expect } from "@playwright/test";
import { emulatorAuth } from "./support/admin";
import { E2E_USER_ID, STORAGE_STATE_PATH } from "./support/emulators";

/**
 * Signs a user in the way the app's client does: an ID token from Firebase
 * Auth (here the emulator) goes to the app's own session route, which sets the
 * session cookie. The signed-in specs start from the saved cookie.
 */
setup("sign in", async ({ request }) => {
  const email = "e2e-user@example.com";
  const password = randomUUID();
  // Unlike deleteUser, this doesn't mind the user not existing yet.
  await emulatorAuth.deleteUsers([E2E_USER_ID]);
  await emulatorAuth.createUser({ uid: E2E_USER_ID, email, password, displayName: "E2E User" });

  const signIn = await request.post(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e`,
    { data: { email, password, returnSecureToken: true } },
  );
  await expect(signIn).toBeOK();
  const { idToken } = (await signIn.json()) as { idToken: string };

  const session = await request.post("/api/auth/session", {
    data: { idToken, createAccount: true },
  });
  await expect(session).toBeOK();
  expect(await session.json()).toEqual({ ok: true });

  await request.storageState({ path: STORAGE_STATE_PATH });
});
