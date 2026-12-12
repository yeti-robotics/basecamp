import { defineConfig } from '@playwright/test';

const dashboard = 'http://127.0.0.1:43172';
const api = 'http://127.0.0.1:43173';

export default defineConfig({
  testDir: '.',
  outputDir: '../.next/browser-test-results',
  // Concurrent route compilation on the shared Next dev server can reload a page mid-save.
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: dashboard,
    launchOptions: { executablePath: process.env.BROWSER_EXECUTABLE },
  },
  webServer: [
    {
      command: 'pnpm exec tsc -p tsconfig.profile.json && node dist/profile-api.js',
      cwd: '../../../e2e',
      url: `${api}/health`,
    },
    {
      command: 'pnpm exec next dev --webpack --hostname 127.0.0.1 --port 43172',
      cwd: '..',
      env: { API_INTERNAL_URL: api },
      url: `${dashboard}/auth`,
      timeout: 90_000,
    },
  ],
});
