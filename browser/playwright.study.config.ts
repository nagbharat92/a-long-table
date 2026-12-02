import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/pilot',
  testMatch: ['shared-study.spec.ts', 'uplands-study.spec.ts', 'shape-study.spec.ts', 'study-side-panel.spec.ts', 'terrain-components.spec.ts', 'benches-study.spec.ts', 'paths-study.spec.ts'],
  outputDir: './test-results/shared-study',
  workers: 1,
  timeout: 180000,
  expect: { timeout: 30000 },
  use: {
    baseURL: `http://127.0.0.1:${process.env.STUDY_PREVIEW_PORT ?? '5195'}`,
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
    launchOptions: {
      executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary',
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    trace: 'retain-on-failure',
  },
});
