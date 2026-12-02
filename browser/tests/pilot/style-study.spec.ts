import { expect, test } from '@playwright/test';
import { presentationImage, presentationPixels } from './island-presentation';

test.use({ reducedMotion: 'reduce' });
const paused = 'water=still&cloudMotion=still';

test('style panel contains only style controls, with orbit and zoom on stage', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`/#/style?${paused}`);
  const root = page.locator('[data-route="style"]');
  const surface = page.locator('[data-island-surface]');
  await expect(root).toHaveAttribute('data-ready', 'true');
  await expect(surface).toHaveAttribute('data-presentation', 'webgl');
  await expect(surface).toHaveAttribute('data-main-road', 'ready');
  await expect(page.getByRole('slider')).toHaveCount(7);
  for (const name of ['Island seed', 'Trees and bushes', 'Main road prototype', 'Cloud shadows', 'Projection checker', 'Sun direction', 'Shallow color noise']) {
    await expect(page.getByLabel(name, { exact: true })).toHaveCount(0);
  }
  for (const name of ['Generate', 'Elevation plan', 'Animate water', 'Animate cloud shadows', 'Blockout']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: 'Visual reference' })).toHaveCount(0);
  await expect(page.getByText('Preview settings', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Frame study' })).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Dither amount' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Zoom in', exact: true })).toBeVisible();
  await expect(page.locator('.study-viewport-strip').getByRole('button', { name: 'Zoom in', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(surface).toHaveAttribute('data-view', '1');
  await expect(surface).toHaveAttribute('data-turning', 'false');
  await page.reload();
  await expect(root).toHaveAttribute('data-ready', 'true');
  await expect(surface).toHaveAttribute('data-view', '1');
  expect(new URL(page.url()).hash).toContain('#/style?');
  expect(errors).toEqual([]);
});

test('baseline remains pixel-exact to island without the optional foliage layer', async ({ page }) => {
  await page.goto(`/#/style?${paused}&foliage=0`);
  const surface = page.locator('[data-island-surface]');
  await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-ready', 'true');
  const style = await presentationImage(surface);
  const { foliage, style: _style, styleRecipe, styleRevisions, styleDraws, styleRenderer, ...baseline } =
    await page.evaluate(() => window.__pilot!.snapshot()) as Record<string, unknown>;
  await page.goto(`/#/island?seed=902479&mainRoad=1&clouds=1&cloudReflections=1&${paused}`);
  await expect(page.locator('[data-route="island"]')).toHaveAttribute('data-ready', 'true');
  const normalize = (value: Record<string, unknown>) => ({
    ...value, islands: (value.islands as Record<string, unknown>[]).map(({ foliage: _foliage, ...island }) => island),
  });
  expect(normalize(await page.evaluate(() => window.__pilot!.snapshot()) as Record<string, unknown>)).toEqual(normalize(baseline));
  expect(await presentationImage(surface)).toBe(style);
  await expect(page.getByRole('checkbox', { name: 'Main road prototype', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Seed', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Visual style', exact: true })).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Finish strength' })).toHaveCount(0);
});

for (const cpu of [false, true]) {
  test(`URL inspection retains deterministic foliage, diagnostics and shadows (${cpu ? 'CPU' : 'GPU'})`, async ({ page }) => {
    test.setTimeout(120000);
    if (cpu) await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        return type.includes('webgl') ? null : Reflect.apply(get, this, [type, ...args]);
      } as typeof get;
    });
    const surface = page.locator('[data-island-surface]');
    const load = async (query: string) => {
      await page.goto(`/#/style?${paused}&clouds=0&${query}`);
      await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-ready', 'true');
      await expect(surface).toHaveAttribute('data-presentation', cpu || query.includes('projection=plan') ? 'cpu' : 'webgl');
      return presentationPixels(surface);
    };
    const withShadows = await load('');
    const before = await page.evaluate(() => (window.__pilot!.snapshot() as { foliage: { signature: number; trees: number; bushes: number; elevated: number } }).foliage);
    expect(before.trees).toBeGreaterThan(30);
    expect(before.bushes).toBeGreaterThan(20);
    expect(before.elevated).toBeGreaterThan(0);
    const baseline = await load('foliage=0');
    const baselineUnshadowed = await load('foliage=0&shadowStrength=0');
    const unshadowed = await load('shadowStrength=0');
    let receiverPixels = 0;
    for (let i = 0; i < withShadows.length; i += 4) {
      if ([0, 1, 2].every(c => unshadowed[i + c] === baselineUnshadowed[i + c])
        && [0, 1, 2].some(c => withShadows[i + c] < baseline[i + c] - 3)) receiverPixels++;
    }
    expect(receiverPixels).toBeGreaterThan(50);
    expect(await page.evaluate(() => (window.__pilot!.snapshot() as { foliage: { signature: number } }).foliage.signature)).toBe(before.signature);
    await load('projection=plan&foliage=0');
    await expect(surface).toHaveAttribute('data-presentation', 'cpu');
    await expect(page.getByRole('slider', { name: 'Contrast' })).toBeDisabled();
    await load('seed=902486&view=2&foliage=0');
    expect(await page.evaluate(() => (window.__pilot!.snapshot() as { foliage: { signature: number } }).foliage.signature)).not.toBe(before.signature);
  });
}
