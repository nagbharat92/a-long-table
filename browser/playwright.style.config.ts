import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/pilot',
  testMatch: ['style-study.spec.ts', 'style-treatments.spec.ts', 'style-gpu.spec.ts'],
  outputDir: './test-results/style-study',
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: {
    baseURL: 'http://127.0.0.1:5196',
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1440, height: 960 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --port 5196',
    url: 'http://127.0.0.1:5196',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
