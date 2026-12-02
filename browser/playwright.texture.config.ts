import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/texture',
  outputDir: './test-results/texture',
  workers: 1,
  timeout: 120000,
  expect: { timeout: 20000 },
  use: {
    baseURL: process.env.TEXTURE_PREVIEW_URL ?? 'http://127.0.0.1:5197',
    headless: true,
    browserName: 'chromium',
    launchOptions: { executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary' },
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
});
