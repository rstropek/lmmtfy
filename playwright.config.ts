import { defineConfig, devices } from "@playwright/test";

const PORT = 24673;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "android", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: `npx next dev --hostname 127.0.0.1 --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: {
      APP_BASE_URL: `http://localhost:${PORT}`,
      SQLITE_DIR: "./test-results/e2e-data",
    },
  },
});
