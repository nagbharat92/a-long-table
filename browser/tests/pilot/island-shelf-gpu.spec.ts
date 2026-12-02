import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { build } from 'vite';
import type {} from './fixtures/island-shelf-gpu';

test.use({
  headless: true,
  launchOptions: { executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary' },
});
let fixtureCode: string;
test.beforeAll(async () => {
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { write: false, minify: false, lib: {
      entry: resolve('tests/pilot/fixtures/island-shelf-gpu.ts'), formats: ['es'],
    } },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunk = outputs.flatMap(output => 'output' in output ? output.output : []).find(item => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error('Could not bundle shelf GPU fixture.');
  fixtureCode = chunk.code;
});

test.beforeEach(async ({ page }) => {
  await page.route('**/__shelf-gpu.js', route => route.fulfill({ contentType: 'text/javascript', body: fixtureCode }));
  await page.route('**/__shelf-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Shelf shader fixture</title>' }));
  await page.goto('/__shelf-fixture');
  await page.addScriptTag({ type: 'module', url: '/__shelf-gpu.js' });
});

test('GPU simplex retains FastNoiseLite OpenSimplex2S across seeds, scales and negative coordinates', async ({ page }) => {
  const result = await page.evaluate(() => window.shelfGpuFixture.compareNoise());
  console.info('Shelf noise parity', JSON.stringify(result));
  expect(result.samples).toBe(107520);
  expect(result.maximum).toBeLessThan(0.00015);
});

test('GPU shelf depth matches CPU on straight and curved coasts for all 16 controls and extremes', async ({ page }) => {
  test.setTimeout(90000);
  const results = await page.evaluate(() => window.shelfGpuFixture.compareMask());
  console.info('Shelf mask parity', JSON.stringify({
    cases: results.length, samples: results.reduce((sum, result) => sum + result.samples, 0),
    maximum: Math.max(...results.map(result => result.maximum)),
    maximumMean: Math.max(...results.map(result => result.mean)),
  }));
  expect(results).toHaveLength(70);
  for (const result of results) {
    expect(result.maximum, `${result.coast}: ${result.settings}`).toBeLessThanOrEqual(2);
    expect(result.mean, `${result.coast}: ${result.settings}`).toBeLessThan(0.15);
  }
});
