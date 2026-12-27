import { defineConfig, devices } from '@playwright/test';

/**
 * E2E configuration for the Energent Task page.
 *
 * Port 3000 is shared with the workspace hub: when something already answers on
 * http://localhost:3000 (the hub serving the built app locally), Playwright
 * reuses it; in CI, where the port is free, `npm run dev` is started instead.
 * Upstream fixture CORS only allows Origin http://localhost:3000, so the base
 * URL must stay on that port.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    video: 'on',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chrome',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
