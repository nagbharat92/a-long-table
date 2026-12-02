import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { presentationImage } from './island-presentation';

test.use({ reducedMotion: 'reduce' });
const paused = 'water=still&cloudMotion=still';
const ready = async (page: Page) => expect(page.locator('[data-route="style"]')).toHaveAttribute('data-ready', 'true');
const snapshot = (page: Page) => page.evaluate(() => window.__pilot!.snapshot()) as Promise<Record<string, unknown>>;
const sceneState = (page: Page) => page.evaluate(() => {
  const { style, styleRecipe, styleRevisions, styleDraws, styleRenderer, ...scene } = window.__pilot!.snapshot() as Record<string, unknown>;
  const surface = document.querySelector<HTMLElement>('[data-island-surface]')!;
  const frame = document.querySelector('.landform-canvas-frame')!;
  return { scene, zoom: surface.dataset.magnification, yaw: surface.dataset.yaw,
    water: surface.dataset.waterTime, cloud: surface.dataset.cloudTime, left: frame.scrollLeft, top: frame.scrollTop };
});

test('strength explains neutral defaults and blends visible adjustments without trapping a zero-strength recipe', async ({ page }) => {
  await page.goto(`/#/style?style=diorama&styleStrength=0&${paused}`);
  await ready(page);
  const surface = page.locator('[data-island-surface]');
  const strength = page.getByRole('slider', { name: 'Finish strength', exact: true });
  const contrast = page.getByRole('slider', { name: 'Contrast', exact: true });
  const original = await presentationImage(surface);
  await expect(strength).toBeDisabled();
  await expect(strength).toHaveAccessibleDescription(/No GPU adjustments to blend/);
  await expect(contrast).toBeEnabled();
  await contrast.fill('1.5');
  await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-style-revision', '1');
  await expect(strength).toBeEnabled();
  expect(await presentationImage(surface)).toBe(original);
  await strength.fill('1');
  await expect.poll(() => presentationImage(surface)).not.toBe(original);
  const full = await presentationImage(surface);
  await strength.fill('0.5');
  await expect.poll(() => presentationImage(surface)).not.toBe(full);
  expect(await presentationImage(surface)).not.toBe(original);
  await strength.fill('0');
  await expect.poll(() => presentationImage(surface)).toBe(original);
  await expect(strength).toBeEnabled();
  await strength.fill('1');
  await expect.poll(() => presentationImage(surface)).toBe(full);
  await contrast.fill('1');
  await expect(strength).toBeDisabled();
  await expect.poll(() => presentationImage(surface)).toBe(original);
  await contrast.fill('1.5');
  await expect(strength).toBeEnabled();
  await page.getByRole('button', { name: 'Reset style', exact: true }).click();
  await expect(strength).toBeDisabled();
  await expect.poll(() => presentationImage(surface)).toBe(original);
  await page.getByRole('combobox', { name: 'Visual style', exact: true }).selectOption('coastal');
  await expect(strength).toBeDisabled();
});

test('GPU edits are coalesced uniform draws without atlas work, compilation or scene changes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const counters: Record<string, number> = {};
    (window as unknown as { gpuCalls: Record<string, number> }).gpuCalls = counters;
    for (const name of ['compileShader', 'createProgram', 'createTexture', 'bufferData', 'texImage2D', 'texSubImage2D', 'copyTexSubImage2D', 'uniform1f', 'drawArrays'] as const) {
      const original = WebGLRenderingContext.prototype[name];
      Object.defineProperty(WebGLRenderingContext.prototype, name, { value: function(this: WebGLRenderingContext, ...args: unknown[]) {
        counters[name] = (counters[name] ?? 0) + 1;
        return Reflect.apply(original, this, args);
      } });
    }
    const original = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function(...args) {
      counters.cpuReadback = (counters.cpuReadback ?? 0) + 1;
      return Reflect.apply(original, this, args);
    };
  });
  await page.goto(`/#/style?style=diorama&${paused}`);
  await ready(page);
  const surface = page.locator('[data-island-surface]');
  const approved = await presentationImage(surface);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(surface).toHaveAttribute('data-turning', 'false');
  await page.getByRole('slider', { name: 'Contrast', exact: true }).fill('1.1');
  await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-style-revision', '1');
  const before = await sceneState(page);
  const counters = () => page.evaluate(() => ({ ...(window as unknown as { gpuCalls: Record<string, number> }).gpuCalls }));
  const calls = await counters();
  const beforeDraws = (await snapshot(page)).styleDraws as number;
  await page.getByRole('slider', { name: 'Contrast', exact: true }).evaluate((input: HTMLInputElement) => {
    for (let i = 0; i < 100; i++) {
      input.value = String(1.2 + i / 200);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-style-revision', '101');
  expect((await snapshot(page)).styleDraws).toBe(beforeDraws + 1);
  const after = await counters();
  for (const key of ['compileShader', 'createProgram', 'createTexture', 'texImage2D', 'texSubImage2D', 'cpuReadback']) {
    expect(after[key], key).toBe(calls[key]);
  }
  expect(after.copyTexSubImage2D).toBe(calls.copyTexSubImage2D + 1);
  expect(after.uniform1f).toBeGreaterThan(calls.uniform1f);
  expect(await page.locator('.island-orbit-canvas').evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl')!.getError())).toBe(0);
  expect(await sceneState(page)).toEqual(before);
  await page.getByRole('button', { name: 'Reset style', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Contrast', exact: true })).toHaveValue('1');
  await page.getByRole('button', { name: 'Rotate island left', exact: true }).click();
  await expect(surface).toHaveAttribute('data-turning', 'false');
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  expect(await presentationImage(surface)).toBe(approved);
  expect(errors).toEqual([]);
});

test('each GPU stage affects rendered pixels; bypass, persistence, reset and presets are exact', async ({ page }) => {
  await page.goto(`/#/style?style=coastal&${paused}`);
  await ready(page);
  const root = page.locator('[data-route="style"]');
  const surface = page.locator('[data-island-surface]');
  const original = await presentationImage(surface);
  const edit = async (name: string, value: string) => {
    const revision = (await snapshot(page)).styleRevisions as number;
    await page.getByRole('slider', { name, exact: true }).fill(value);
    await expect(root).toHaveAttribute('data-style-revision', String(revision + 1));
  };
  for (const [name, value] of [['Contrast', '1.5'], ['Lightness', '0.2'], ['Color strength', '0'], ['Tone banding', '1']]) {
    await edit(name, value);
    expect(await presentationImage(surface), name).not.toBe(original);
    await page.getByRole('button', { name: 'Reset style', exact: true }).click();
    await expect.poll(() => presentationImage(surface)).toBe(original);
  }
  await edit('Tone banding', '1');
  const banded = await presentationImage(surface);
  await edit('Dither amount', '1');
  const dithered = await presentationImage(surface);
  expect(dithered).not.toBe(banded);
  await edit('Dither scale', '4');
  const scaled = await presentationImage(surface);
  expect(scaled).not.toBe(dithered);
  await edit('Finish strength', '0');
  expect(await presentationImage(surface)).toBe(original);
  await expect(page.getByRole('slider', { name: 'Contrast', exact: true })).toBeDisabled();
  await edit('Finish strength', '1');
  expect(await presentationImage(surface)).toBe(scaled);
  const query = new URL(page.url()).hash;
  await page.reload();
  await ready(page);
  expect(new URL(page.url()).hash).toBe(query);
  expect(await presentationImage(surface)).toBe(scaled);
  await page.getByRole('combobox', { name: 'Visual style', exact: true }).selectOption('baseline');
  await expect(root).toHaveAttribute('data-style', 'baseline');
  await expect(page.getByRole('slider', { name: 'Tone banding', exact: true })).toHaveValue('0');
  await page.getByRole('combobox', { name: 'Visual style', exact: true }).selectOption('coastal');
  await expect.poll(() => presentationImage(surface)).toBe(original);
});

for (const mode of ['unavailable', 'lost'] as const) test(`GPU ${mode} disables editing and retains the URL recipe`, async ({ page }) => {
  if (mode === 'unavailable') await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      return type.includes('webgl') ? null : Reflect.apply(get, this, [type, ...args]);
    } as typeof get;
  });
  await page.goto(`/#/style?style=diorama&styleContrast=1.4&${paused}`);
  await ready(page);
  if (mode === 'lost') await page.locator('.island-orbit-canvas').evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext('webgl')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.getByRole('slider', { name: 'Contrast', exact: true })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Visual style', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reset style', exact: true })).toBeDisabled();
  await expect(page.locator('.p-style-study .p-tools .landform-status')).toContainText(mode === 'lost' ? 'GPU context lost' : 'GPU editing unavailable');
  expect(new URL(page.url()).hash).toContain('styleContrast=1.4');
  expect((await snapshot(page)).styleRenderer).toBe('unsupported');
});

test('desktop and mobile GPU recipe layout and rendered comparison', async ({ page }) => {
  await mkdir('test-results/style-gpu', { recursive: true });
  await page.goto(`/#/style?style=diorama&${paused}`);
  await ready(page);
  await page.screenshot({ path: 'test-results/style-gpu/desktop-default.png', fullPage: true });
  await page.getByRole('slider', { name: 'Tone banding', exact: true }).fill('0.8');
  await page.getByRole('slider', { name: 'Dither scale', exact: true }).fill('3');
  await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-style-revision', '2');
  await page.screenshot({ path: 'test-results/style-gpu/desktop-gpu-edit.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('slider', { name: 'Contrast', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/style-gpu/mobile-gpu-edit.png', fullPage: true });
  await page.getByRole('slider', { name: 'Contrast', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('slider', { name: 'Contrast', exact: true })).toHaveValue('1.01');
  await page.getByRole('button', { name: 'Reset style', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Reset style', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/style-gpu/mobile-controls.png', fullPage: true });
});

for (const query of ['styleLight=NaN', 'styleScale=', 'styleContrast=1&styleContrast=2']) {
  test(`invalid GPU recipe URL is rejected: ${query}`, async ({ page }) => {
    await page.goto(`/#/style?${query}`);
    await expect(page.getByRole('alert')).toContainText(query.includes('&') ? 'Duplicate styleContrast.' : 'Invalid style');
    await expect(page.locator('[data-island-surface]')).toHaveCount(0);
  });
}
