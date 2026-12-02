import { expect, test } from '@playwright/test';
import { CLIFF_FIELDS } from '../../src/uplands-study/cliff-settings';
import { presentationImage } from './island-presentation';

const studyUrl = '/#/uplands-material?seed=902486&view=2&water=still&cloudMotion=still&clouds=0&mainRoad=0';
const ready = '[data-route="uplands-material"][data-ready="true"]';

test('cliff playground contains only material controls and preserves terrain while editing both techniques', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(studyUrl);
  await expect(page.locator(ready)).toBeVisible();
  await expect(page).toHaveTitle('Cliff material');
  await expect(page.locator('.study-cell')).toHaveCount(4);
  await expect(page.locator('.study-cell:visible')).toHaveCount(1);
  await expect(page.locator('.study-cell:visible .study-loading')).toBeHidden();
  await expect(page.locator('.study-viewport-strip')).toContainText('Seed 902486');
  await expect(page.locator('.study-viewport-strip').getByRole('button', { name: 'Zoom in', exact: true })).toBeVisible();
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-presentation', 'webgl');
  await expect(canvas).toHaveAttribute('data-cliff-gpu', 'true');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText([
    'Cliff material', 'Structure', 'Weathering', 'Surface', 'Wrapping',
  ]);
  for (const name of ['Main road prototype', 'Island seed', 'Elevation plan', 'Animate water', 'Generate', 'Preview settings']) {
    await expect(panel.getByText(name, { exact: true })).toHaveCount(0);
  }
  await expect(panel.getByRole('slider')).toHaveCount(CLIFF_FIELDS.length);
  const before = await page.evaluate(() => window.__pilot!.snapshot());
  const originalImage = await presentationImage(canvas);
  const mode = page.getByRole('combobox', { name: 'Cliff technique' });
  await mode.selectOption('tile');
  await expect(canvas).toHaveAttribute('data-cliff-technique', 'tile');
  expect(await presentationImage(canvas)).not.toBe(originalImage);
  const tileImage = await presentationImage(canvas);
  const height = page.locator('[data-cliff-setting="height"]');
  await height.fill('0');
  await height.dispatchEvent('input');
  await expect.poll(() => presentationImage(canvas)).not.toBe(tileImage);
  expect(new URL(page.url()).hash).toContain('rockHeight=0');
  const after = await page.evaluate(() => window.__pilot!.snapshot()) as Record<string, unknown>;
  expect(after.triangles).toEqual((before as Record<string, unknown>).triangles);
  expect(after.ascents).toEqual((before as Record<string, unknown>).ascents);
  expect(after.heightComposition).toEqual((before as Record<string, unknown>).heightComposition);
  await page.reload();
  await expect(page.locator(ready)).toBeVisible();
  await expect(mode).toHaveValue('tile');
  await expect(height).toHaveValue('0');
  await page.getByRole('button', { name: 'Reset material', exact: true }).click();
  await expect(mode).toHaveValue('tile');
  await expect(height).not.toHaveValue('0');
  const toggle = page.getByRole('checkbox', { name: 'Procedural cliff material', exact: true });
  await toggle.uncheck();
  await expect(canvas).toHaveAttribute('data-cliff-gpu', 'false');
  await expect(height).toBeDisabled();
  await toggle.check();
  await expect(height).toBeEnabled();
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-view', '3');
  await expect(canvas).toHaveAttribute('data-turning', 'false');
  expect(new URL(page.url()).hash).toContain('rockMode=tile');
  expect(errors).toEqual([]);
});

test('live sliders change rendered pixels without recreating the GPU canvas', async ({ page }) => {
  await page.goto(studyUrl);
  await expect(page.locator(ready)).toBeVisible();
  const canvas = page.locator('[data-island-surface="true"]');
  const gpu = page.locator('.island-orbit-canvas');
  const atlasBakes = await gpu.getAttribute('data-orbit-atlas-bakes');
  await page.locator('.island-orbit-canvas').evaluate(node => { node.setAttribute('data-test-token', 'same-context'); });
  for (const key of ['scale', 'stretch', 'warp', 'height', 'erosion', 'dirt', 'rotation', 'offsetX']) {
    const input = page.locator(`[data-cliff-setting="${key}"]`);
    const before = await presentationImage(canvas);
    await input.evaluate((node: HTMLInputElement) => {
      node.value = node.value === node.max ? node.min : node.max;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect.poll(() => presentationImage(canvas), { message: `${key} changes the GPU material` }).not.toBe(before);
  }
  await expect(gpu).toHaveAttribute('data-test-token', 'same-context');
  await expect(gpu).toHaveAttribute('data-orbit-atlas-bakes', atlasBakes!);
  await expect(gpu).toHaveAttribute('data-cliff-tile-bakes', '0');
  await page.getByRole('combobox', { name: 'Cliff technique' }).selectOption('tile');
  const tileBakes = Number(await gpu.getAttribute('data-cliff-tile-bakes'));
  expect(tileBakes).toBeGreaterThan(0);
  const tileImage = await presentationImage(canvas);
  const tileSize = page.locator('[data-cliff-setting="tileSize"]');
  await tileSize.fill('64');
  await tileSize.dispatchEvent('input');
  await expect.poll(() => presentationImage(canvas)).not.toBe(tileImage);
  await expect(gpu).toHaveAttribute('data-cliff-tile-bakes', String(tileBakes));
  const scale = page.locator('[data-cliff-setting="scale"]');
  await scale.fill('14');
  await scale.dispatchEvent('input');
  await expect.poll(async () => Number(await gpu.getAttribute('data-cliff-tile-bakes'))).toBeGreaterThan(tileBakes);
  await expect(gpu).toHaveAttribute('data-orbit-atlas-bakes', atlasBakes!);
});

test('pale stone does not double-darken the existing shadowed cliff lighting', async ({ page }) => {
  await page.goto(`${studyUrl.replace('view=2', 'view=0')}&rockScale=14&rockStretch=2&rockHeight=0.5&rockFractures=0.35&rockCrackWidth=0.035&rockDetail=0.15&rockDirt=0.15&rockPixelSize=0.5`);
  await expect(page.locator(ready)).toBeVisible();
  const surface = page.locator('[data-island-surface="true"]');
  const toggle = page.getByRole('checkbox', { name: 'Procedural cliff material', exact: true });
  await toggle.uncheck();
  const before = await presentationImage(surface);
  await toggle.check();
  for (const mode of ['volume', 'tile']) {
    await page.getByRole('combobox', { name: 'Cliff technique' }).selectOption(mode);
    const after = await presentationImage(surface);
    const metrics = await page.evaluate(async ({ before, after }) => {
      async function pixels(url: string) {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      }
      const a = await pixels(before), b = await pixels(after);
      let original = 0, procedural = 0, count = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 6) continue;
        original += a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722;
        procedural += b[i] * 0.2126 + b[i + 1] * 0.7152 + b[i + 2] * 0.0722;
        count++;
      }
      return { count, ratio: procedural / original };
    }, { before, after });
    expect(metrics.count, `${mode} affects visible stone`).toBeGreaterThan(100);
    expect(metrics.ratio, `${mode} preserves the existing shadow transport`).toBeGreaterThan(0.8);
  }
});

test('narrow controls remain keyboard accessible without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 900 });
  await page.goto(studyUrl);
  await expect(page.locator(ready)).toBeVisible();
  const mode = page.getByRole('combobox', { name: 'Cliff technique' });
  await mode.focus();
  await expect(mode).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: 'Procedural cliff material' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('unsupported plan view does not pretend to support live GPU material editing', async ({ page }) => {
  await page.goto(`${studyUrl}&projection=plan`);
  await expect(page.locator(ready)).toBeVisible();
  await expect(page.locator('[data-island-surface="true"]')).toHaveAttribute('data-cliff-gpu', 'false');
  await expect(page.getByText('GPU controls unavailable in this view. Open an oblique view with WebGL enabled.')).toBeVisible();
  for (const [key] of CLIFF_FIELDS) await expect(page.locator(`[data-cliff-setting="${key}"]`)).toBeDisabled();
});

test('malformed settings report errors and ordinary island keeps its baseline controls', async ({ page }) => {
  for (const [url, message] of [
    ['/#/uplands-material?cliffMaterial=invalid', 'Cliff material must be 0 or 1.'],
    ['/#/uplands-material?cliffMaterial=1&cliffMaterial=0', 'Duplicate cliffMaterial.'],
    ['/#/island?version=v2&cliffMaterial=1', 'The cliff material prototype is only available in Uplands study.'],
  ]) {
    await page.goto(url);
    await expect(page.getByRole('alert')).toContainText(message);
  }
  await page.goto('/#/island?seed=902486&water=still&cloudMotion=still');
  await expect(page.locator('[data-route="island"]')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('checkbox', { name: 'Main road prototype', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Cliff technique' })).toHaveCount(0);
});
