import { defineConfig } from '@playwright/test';

const dashboard = 'http://127.0.0.1:43170';
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  outputDir: '../test-results',
  use: {
    baseURL: dashboard,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.BROWSER_EXECUTABLE },
    timezoneId: 'UTC',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node dist/browser-api.js',
      url: 'http://127.0.0.1:43171/health',
      reuseExistingServer: false,
    },
    {
      command: 'pnpm exec next dev --hostname 127.0.0.1 --port 43170',
      cwd: '../apps/dashboard',
      env: { BASECAMP_NEXT_DIST_DIR: '.next-e2e' },
      url: `${dashboard}/auth`,
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
