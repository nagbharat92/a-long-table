import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Uses only its own headless contexts and an already-running preview.
const baseURL = process.env.STYLE_PREVIEW_URL ?? 'http://127.0.0.1:5195';
const directory = 'test-results/style-comparison';
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const styles = ['baseline', 'diorama', 'storybook', 'coastal'];
const evidence = [];
try {
  for (const scenario of [
    { name: 'desktop', seed: 902479, width: 1440, height: 960, view: 0 },
    { name: 'closeup', seed: 902479, width: 1440, height: 960, view: 0, closeup: true },
    { name: 'second-seed-orbit', seed: 902486, width: 1440, height: 960, view: 2 },
    { name: 'mobile', seed: 902479, width: 390, height: 844, view: 0 },
    { name: 'cpu', seed: 902479, width: 1440, height: 960, view: 0, cpu: true },
  ]) {
    const context = await browser.newContext({
      viewport: { width: scenario.width, height: scenario.height }, reducedMotion: 'reduce',
    });
    try {
      if (scenario.cpu) await context.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
          return type.includes('webgl') ? null : Reflect.apply(get, this, [type, ...args]);
        };
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(`${baseURL}/#/style?seed=${scenario.seed}&view=${scenario.view}&water=still&cloudMotion=still`);
      await page.locator('[data-route="style"][data-ready="true"]').waitFor();
      if (scenario.closeup) {
        for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
        await page.locator('.landform-canvas-frame').evaluate(frame => {
          frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) * 0.3;
          frame.scrollTop = (frame.scrollHeight - frame.clientHeight) * 0.4;
        });
      }
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      for (const style of styles) {
        const started = Date.now();
        if (scenario.cpu) {
          await page.goto(`${baseURL}/#/style?style=${style}&seed=${scenario.seed}&view=${scenario.view}&water=still&cloudMotion=still`);
          await page.locator(`[data-route="style"][data-style="${style}"][data-ready="true"]`).waitFor();
        } else {
          await page.getByRole('combobox', { name: 'Visual style', exact: true }).selectOption(style);
        }
        const switchMilliseconds = Date.now() - started;
        const scene = await page.locator('.island-ocean-scene').screenshot({ path: `${directory}/${style}-${scenario.name}-scene.png` });
        if (scenario.name === 'desktop') await page.screenshot({ path: `${directory}/${style}-desktop.png` });
        evidence.push({
          scenario: scenario.name, style, seed: scenario.seed, view: scenario.view,
          switchMilliseconds, changeMode: scenario.cpu ? 'read-only URL load' : 'palette switch',
          imageSHA256: createHash('sha256').update(scene).digest('hex'),
          snapshot: await page.evaluate(() => window.__pilot.snapshot()),
          rendering: await page.locator('[data-island-surface]').evaluate(node => ({
            ...node.dataset,
            panX: node.parentElement.scrollLeft, panY: node.parentElement.scrollTop,
          })),
          errors: [...errors],
        });
      }
      if (scenario.name === 'mobile') {
        await page.getByRole('combobox', { name: 'Visual style', exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${directory}/mobile-controls.png` });
      }
    } finally { await context.close(); }
  }
  await writeFile(`${directory}/evidence.json`, JSON.stringify(evidence, null, 2));
  console.log(`Captured ${evidence.length} matched scenes in ${directory}.`);
  if (evidence.some(record => record.errors.length)) throw new Error('Captured scenes have page errors; inspect evidence.json.');
} finally { await browser.close(); }
