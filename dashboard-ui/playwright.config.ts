// The browser tests: each worker starts the real mock-server binary (MOCK_SERVER_BIN, else the repository's
// target/release/mock-server) with the dashboard embedded, and the specs drive the page it serves (tests/server.ts).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
  },
  // Chromium's own headless mode rather than the headless shell: the shell draws no frames on some hosts (macOS
  // under load), so requestAnimationFrame never fires and every click waits for a stable element forever.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chromium' } }],
});
