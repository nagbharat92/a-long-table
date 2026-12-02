import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: 'pilot-preview.spec.mjs',
  outputDir: './test-results/texture-preview',
  workers: 1,
  timeout: 45000,
  expect: { timeout: 15000 },
  use: {
    headless: true,
    browserName: 'chromium',
    launchOptions: { executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary' },
    trace: 'retain-on-failure',
  },
});
