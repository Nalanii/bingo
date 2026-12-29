import { generateKeyPairSync } from "node:crypto";

/**
 * The e2e app server's own port, so the suite never talks to a dev server on
 * :3001 (which is connected to a real Firebase project).
 */
export const APP_URL = "http://localhost:3101";

/** The signed-in specs' user, created in the Auth emulator by `auth.setup.ts`. */
export const E2E_USER_ID = "e2e-user";

/** Where the setup project saves that user's session cookie (gitignored). */
export const STORAGE_STATE_PATH = "playwright/.auth/user.json";

const EMULATOR_HOST_VARIABLES = [
  "FIREBASE_AUTH_EMULATOR_HOST",
  "FIRESTORE_EMULATOR_HOST",
  "FIREBASE_STORAGE_EMULATOR_HOST",
] as const;

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/;

/**
 * Returns the emulators' project id, or throws unless every Firebase service
 * the app uses points at a local emulator and the project is a `demo-` one,
 * which exists only offline. `firebase emulators:exec` sets all of these.
 */
export function requireEmulatorProject(): string {
  const projectId = process.env.GCLOUD_PROJECT ?? "";
  const notLocal = EMULATOR_HOST_VARIABLES.filter(
    (name) => !LOCAL_HOST.test(process.env[name] ?? ""),
  );
  if (notLocal.length > 0 || !projectId.startsWith("demo-")) {
    throw new Error(
      "The e2e suite only runs against local Firebase emulators with a demo- project. " +
        (notLocal.length > 0
          ? `Not set to a local emulator: ${notLocal.join(", ")}. `
          : `GCLOUD_PROJECT is "${projectId}". `) +
        "Run it with `npm run test:e2e`; see README.md.",
    );
  }
  return projectId;
}

/**
 * Every variable in `.env.example`, set to emulator-only values. Next.js never
 * lets an env file override a variable that is already set, so these keep the
 * real project in a local `.env.local` out of both the build and the server.
 */
export function emulatorAppEnv(): Record<string, string> {
  const projectId = requireEmulatorProject();
  // The Admin SDK insists on a parseable key. This one is made up on the spot
  // and belongs to no account.
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  return {
    NEXT_PUBLIC_FIREBASE_API_KEY: "e2e-placeholder-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: projectId,
    NEXT_PUBLIC_FIREBASE_APP_ID: "e2e-placeholder-app-id",
    NEXT_PUBLIC_SITE_URL: APP_URL,
    FIREBASE_PROJECT_ID: projectId,
    FIREBASE_CLIENT_EMAIL: `e2e@${projectId}.iam.gserviceaccount.com`,
    FIREBASE_PRIVATE_KEY: privateKey,
    FIREBASE_STORAGE_BUCKET: `${projectId}.firebasestorage.app`,
  };
}
