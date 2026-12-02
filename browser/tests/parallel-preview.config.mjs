import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'parallel-preview.spec.mjs',
  outputDir: '../test-results/parallel-preview',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: {
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge-canary',
    headless: true,
    viewport: { width: 1280, height: 850 },
    trace: 'retain-on-failure',
  },
});
