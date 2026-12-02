import { expect, test, type Page } from '@playwright/test';

test.use({
  headless: true,
  launchOptions: { executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary' },
});

interface StudySnapshot {
  generationCount: number;
  cachedIslands: number;
  islands: { seed: number; camera: { zoom: number; x: number; y: number }; visible: boolean; view: number; cloudSeconds: number; waterShapeRevision: number }[];
}
const snapshot = (page: Page) => page.evaluate(() => window.__pilot!.snapshot() as StudySnapshot);

test('layout changes reuse generated data and retain separate layout cameras in a bounded session', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect(page).toHaveTitle('Water');
  const dock = page.locator('.study-view-dock');
  const layout = dock.getByRole('group', { name: 'Island layout' });
  const one = layout.getByRole('button', { name: 'One island', exact: true });
  const four = layout.getByRole('button', { name: 'Four islands', exact: true });
  await expect(page.getByRole('navigation', { name: 'Project' })).toHaveCount(0);
  await expect(page.locator('.has-study-side-panel > .p-panel')).toBeVisible();
  await expect(page.getByLabel('Shelf width', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Split view|3D|Top-down/ })).toHaveCount(0);
  await expect(layout.locator('svg')).toHaveCount(2);
  await expect(one).toHaveAttribute('aria-pressed', 'true');
  await expect(dock.getByRole('group', { name: 'Island camera' })).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    const stage = (await page.locator('.p-stage').boundingBox())!;
    const bar = (await dock.locator('.view-hud').boundingBox())!;
    expect(bar.x + bar.width / 2).toBeCloseTo(stage.x + stage.width / 2, 0);
    expect(stage.y + stage.height - bar.y - bar.height).toBeCloseTo(12, 0);
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect.poll(async () => (await snapshot(page)).generationCount).toBe(1);
  const firstCanvas = await page.locator('canvas[data-island-surface]').elementHandle();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).islands[0].camera.zoom).toBe(1.25);
  await four.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Generate four random islands', exact: true })).toBeEnabled({ timeout: 60000 });
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(dock.getByRole('group', { name: 'Island camera' })).toHaveCount(0);
  await expect(page.locator('.study-cell').getByRole('group', { name: 'Island camera' })).toHaveCount(4);
  const firstGrid = await snapshot(page);
  expect(firstGrid.generationCount).toBe(4);
  expect(firstGrid.cachedIslands).toBe(4);
  expect(await firstCanvas!.evaluate(canvas => canvas.isConnected)).toBe(true);
  expect(firstGrid.islands[0].camera.zoom).toBe(1);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).nth(1).click();
  await expect.poll(async () => (await snapshot(page)).islands[1].camera.zoom).toBe(1.25);
  for (let index = 0; index < 3; index++) {
    await page.getByRole('button', { name: 'One island', exact: true }).click();
    expect((await snapshot(page)).islands.map(island => island.visible)).toEqual([true, false, false, false]);
    expect((await snapshot(page)).islands[0].camera.zoom).toBe(1.25);
    await page.getByRole('button', { name: 'Four islands', exact: true }).click();
    expect((await snapshot(page)).islands[1].camera.zoom).toBe(1.25);
  }
  const final = await snapshot(page);
  expect(final.generationCount).toBe(4);
  expect(final.islands.map(island => island.seed)).toEqual(firstGrid.islands.map(island => island.seed));
  expect(await page.locator('canvas[data-island-surface]').count()).toBe(4);
  await page.getByRole('button', { name: 'One island', exact: true }).click();
  await page.getByLabel('Shelf width', { exact: true }).fill('100');
  await page.getByRole('tab', { name: 'Colors', exact: true }).click();
  await page.getByLabel('Middle-blue band width', { exact: true }).fill('100');
  await page.getByLabel('Middle-blue band width', { exact: true }).fill('50');
  await expect.poll(async () => (await snapshot(page)).islands[0].waterShapeRevision).toBe(1);
  expect((await snapshot(page)).islands.slice(1).map(island => island.waterShapeRevision)).toEqual([0, 0, 0]);
  await page.getByRole('button', { name: 'Four islands', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).islands.map(island => island.waterShapeRevision)).toEqual([1, 1, 1, 1]);
  expect((await snapshot(page)).generationCount).toBe(4);
});

test('drag, trackpad pan, anchored wheel zoom and Fit stay local to their viewport', async ({ page }) => {
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  const frame = page.locator('.landform-canvas-frame').first();
  await frame.focus();
  await page.keyboard.press('+');
  await expect.poll(async () => (await snapshot(page)).islands[0].camera.zoom).toBe(1.25);
  const box = (await frame.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20);
  await page.mouse.up();
  expect((await snapshot(page)).islands[0].camera).toEqual({ zoom: 1.25, x: 40, y: 20 });
  await frame.dispatchEvent('wheel', { deltaMode: 0, deltaX: 10, deltaY: 5 });
  expect((await snapshot(page)).islands[0].camera).toEqual({ zoom: 1.25, x: 30, y: 15 });
  const clientX = Math.round(box.x + box.width / 2 + 100);
  const clientY = Math.round(box.y + box.height / 2 + 60);
  const anchor = { x: clientX - box.x - box.width / 2, y: clientY - box.y - box.height / 2 };
  await frame.dispatchEvent('wheel', {
    deltaMode: 1, deltaY: -3,
    clientX, clientY,
  });
  await expect.poll(async () => (await snapshot(page)).islands[0].camera.zoom).toBeGreaterThan(1.4);
  await page.waitForTimeout(180);
  const closer = (await snapshot(page)).islands[0].camera;
  expect((anchor.x - closer.x) / closer.zoom).toBeCloseTo((anchor.x - 30) / 1.25, 4);
  expect((anchor.y - closer.y) / closer.zoom).toBeCloseTo((anchor.y - 15) / 1.25, 4);
  await frame.dispatchEvent('wheel', { deltaMode: 0, deltaY: -100, ctrlKey: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 });
  await page.waitForTimeout(180);
  expect((await snapshot(page)).islands[0].camera.zoom).toBeGreaterThan(closer.zoom);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  expect((await snapshot(page)).islands[0].camera).toEqual({ zoom: 1, x: 0, y: 0 });
  await frame.focus();
  for (let index = 0; index < 20; index++) await page.keyboard.press('+');
  await page.waitForTimeout(180);
  expect((await snapshot(page)).islands[0].camera.zoom).toBe(6);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(page.locator('.study-seed-form').getByRole('textbox')).toHaveValue('902486');
  await expect(page.locator('.view-hud-seed')).toBeHidden();
  await expect(page.locator('.view-hud-seed input, .study-viewport-strip')).toHaveCount(0);
});
