import { expect, test } from '@playwright/test';
import { presentationImage } from './island-presentation';
import { resolve } from 'node:path';
import { build } from 'vite';
import type {} from './fixtures/island-cloud-shadows';

const route = '/#/island?seed=902479&clouds=1&cloudMotion=still&water=still&shadowQuality=512';
const surfaceSelector = 'canvas[data-island-surface="true"]';

test('GPU and CPU cloud fields agree across seeds, elevations and time', async ({ page }) => {
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { write: false, minify: false, lib: {
      entry: resolve('tests/pilot/fixtures/island-cloud-shadows.ts'), formats: ['es'],
    } },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunk = outputs.flatMap(output => 'output' in output ? output.output : []).find(item => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error('Could not bundle cloud field comparison.');
  await page.route('**/__cloud-field.js', route => route.fulfill({ contentType: 'text/javascript', body: chunk.code }));
  await page.goto('/#/');
  await page.addScriptTag({ type: 'module', url: '/__cloud-field.js' });
  for (const result of await page.evaluate(() => window.compareCloudField())) {
    expect(result.mismatchFraction, JSON.stringify(result)).toBeLessThan(0.001);
  }
  for (const result of await page.evaluate(() => window.compareCloudField(true))) {
    expect(result.mismatchFraction, JSON.stringify(result)).toBeLessThan(0.001);
  }
});

test('reflections toggle reversibly, persist, pause exactly and leave land and geometry unchanged', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${route}&cloudReflections=1`);
  const surface = page.locator(surfaceSelector), gpu = page.locator('.island-orbit-canvas');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(gpu).toHaveAttribute('data-cloud-reflections', 'reflected-cloud-plane');
  const geometry = () => surface.evaluate(node => ['triangles', 'sourceTriangles', 'ascents', 'elevationHeights']
    .map(key => (node as HTMLCanvasElement).dataset[key]));
  const before = await geometry(), reflected = await presentationImage(surface);
  await page.waitForTimeout(300);
  expect(await presentationImage(surface)).toBe(reflected);
  const toggle = page.getByRole('checkbox', { name: 'Cloud reflections', exact: true });
  await toggle.uncheck();
  await expect(gpu).toHaveAttribute('data-cloud-reflections', 'off');
  expect(await presentationImage(surface)).not.toBe(reflected);
  await toggle.check();
  expect(await presentationImage(surface)).toBe(reflected);
  expect(await geometry()).toEqual(before);
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(gpu).toHaveAttribute('data-cloud-reflections', 'reflected-cloud-plane');
  await page.getByRole('checkbox', { name: 'Projection checker', exact: true }).check();
  await expect(gpu).toHaveAttribute('data-cloud-reflections', 'off');
  await expect(toggle).toBeDisabled();
  expect(errors).toEqual([]);
});

test('clouds shade the GPU scene, toggle reversibly and leave geometry unchanged', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(route);
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const surface = page.locator(surfaceSelector);
  const gpu = page.locator('.island-orbit-canvas');
  await expect(surface).toHaveAttribute('data-presentation', 'webgl');
  await expect(gpu).toHaveAttribute('data-cloud-shadows', 'world-space-banded');
  const geometry = () => surface.evaluate(node => ['triangles', 'sourceTriangles', 'ascents', 'elevationHeights']
    .map(key => (node as HTMLCanvasElement).dataset[key]));
  const before = await geometry();
  const shaded = await presentationImage(surface);
  await page.getByRole('checkbox', { name: 'Cloud shadows', exact: true }).uncheck();
  await expect(gpu).toHaveAttribute('data-cloud-shadows', 'off');
  expect(await presentationImage(surface)).not.toBe(shaded);
  await page.getByRole('checkbox', { name: 'Cloud shadows', exact: true }).check();
  await expect(gpu).toHaveAttribute('data-cloud-shadows', 'world-space-banded');
  expect(await presentationImage(surface)).toBe(shaded);
  expect(await geometry()).toEqual(before);
  expect(errors).toEqual([]);
});

test('software water and its full-scene backdrop restore exactly when reflections toggle', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 720 });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: function (this: HTMLCanvasElement, ...args: unknown[]) {
      if (this.matches('.island-orbit-canvas') && args[0] === 'webgl') return null;
      return Reflect.apply(original, this, args);
    } });
  });
  await page.goto(`${route}&cloudReflections=1`);
  const surface = page.locator(surfaceSelector), backdrop = page.locator('.island-ocean-backdrop');
  await expect(surface).toHaveAttribute('data-presentation', 'cpu');
  await expect(backdrop).toBeVisible();
  const reflected = await presentationImage(surface);
  const ocean = () => backdrop.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const reflectedOcean = await ocean();
  const toggle = page.getByRole('checkbox', { name: 'Cloud reflections', exact: true });
  await toggle.uncheck();
  expect(await presentationImage(surface)).not.toBe(reflected);
  expect(await ocean()).not.toBe(reflectedOcean);
  await toggle.check();
  expect(await presentationImage(surface)).toBe(reflected);
  expect(await ocean()).toBe(reflectedOcean);
});

test('clouds have an independent clock, exact pause, URL persistence and diagnostic suppression', async ({ page }) => {
  await page.goto(route);
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const surface = page.locator(surfaceSelector);
  await page.getByRole('button', { name: 'Animate cloud shadows', exact: true }).click();
  await expect.poll(async () => Number(await surface.getAttribute('data-cloud-time'))).toBeGreaterThan(0.25);
  expect(await surface.getAttribute('data-water-time')).toBe('0.000');
  await page.getByRole('button', { name: 'Pause cloud shadows', exact: true }).click();
  const paused = await presentationImage(surface), time = await surface.getAttribute('data-cloud-time');
  await page.waitForTimeout(350);
  expect(await presentationImage(surface)).toBe(paused);
  expect(await surface.getAttribute('data-cloud-time')).toBe(time);
  await page.getByRole('checkbox', { name: 'Projection checker', exact: true }).check();
  await expect(page.locator('.island-orbit-canvas')).toHaveAttribute('data-cloud-shadows', 'off');
  await expect(page.getByRole('button', { name: 'Animate cloud shadows', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Projection checker', exact: true }).uncheck();
  await page.reload();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('checkbox', { name: 'Cloud shadows', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Animate cloud shadows', exact: true })).toBeEnabled();
});

test('reduced motion starts clouds paused and malformed parameters fail explicitly', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/island?seed=77&clouds=1&water=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('button', { name: 'Animate cloud shadows', exact: true })).toBeVisible();
  await page.goto('/#/island?seed=77&clouds=wrong');
  await expect(page.getByRole('alert')).toContainText('Cloud shadows must be 0 or 1');
  await page.goto('/#/island?seed=77&cloudReflections=wrong');
  await expect(page.getByRole('alert')).toContainText('Cloud reflections must be 0 or 1');
});
