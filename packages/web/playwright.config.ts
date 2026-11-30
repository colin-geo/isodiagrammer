import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests run against the production build (`vite preview`).
 * Set CHROMIUM_PATH to use a system Chromium instead of Playwright's download (a full build,
 * not a headless shell, so the text-width test holds).
 */
const executablePath = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:4173",
    ...devices["Desktop Chrome"],
    // The full Chromium build, not the default headless shell: the shell rounds glyph advances
    // to whole pixels, so its text widths differ from real browsers (and from textWidth).
    channel: "chromium",
    viewport: { width: 1400, height: 860 },
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: "npx vite build && npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
