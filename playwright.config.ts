import { defineConfig, devices } from "@playwright/test";
import { APP_URL, emulatorAppEnv, STORAGE_STATE_PATH } from "./e2e/support/emulators";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: APP_URL,
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
  },
  // Chromium only for now — fast CI; add more browsers if cross-browser bugs show up.
  projects: [
    {
      name: "setup",
      testMatch: "auth.setup.ts",
    },
    {
      name: "signed-out",
      testIgnore: "signed-in/**",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "signed-in",
      testMatch: "signed-in/**/*.spec.ts",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], storageState: STORAGE_STATE_PATH },
    },
  ],
  webServer: {
    // Always builds, even in CI: NEXT_PUBLIC_* values are fixed at build time,
    // so an earlier build could point the browser at another project.
    command: `npm run build && npx next start -p ${new URL(APP_URL).port}`,
    url: APP_URL,
    // Throws unless the emulators are running, which stops the whole run
    // before anything starts.
    env: emulatorAppEnv(),
    // Never test against a server this config didn't start: it could be
    // connected to a real Firebase project.
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
