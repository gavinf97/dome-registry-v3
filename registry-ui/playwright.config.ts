import { defineConfig, devices } from '@playwright/test';

/** Runs against the example data build, so no server or database is needed. */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/playwright',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4311', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx ng build -c mock && node e2e/serve.mjs',
    url: 'http://127.0.0.1:4311',
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
