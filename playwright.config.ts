import { defineConfig, devices } from "@playwright/test";

const localUrl = process.env.E2E_SUPABASE_URL;
const localPublishableKey = process.env.E2E_SUPABASE_PUBLISHABLE_KEY;

if (!localUrl || !localPublishableKey) {
  throw new Error("Run local browser checks through npm run test:e2e:local.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --port 3100",
    url: "http://127.0.0.1:3100",
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: localUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: localPublishableKey,
      NEXT_PUBLIC_PRODUCT_NAME: "Memory Forge E2E",
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["iPhone 13"], browserName: "chromium" } },
  ],
});
