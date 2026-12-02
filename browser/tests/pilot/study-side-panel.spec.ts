import { expect, test } from '@playwright/test';

test('UI Explorer keeps the original viewport and shows the inset side panel', async ({ page }, testInfo) => {
  await page.goto('/#/ui');
  const stage = page.locator('.p-stage');
  const bounds = await stage.boundingBox();
  await page.getByRole('link', { name: 'Side panel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Side panel', exact: true })).toBeVisible();
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.p-settings')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Development updates' })).toHaveCount(0);
  await expect(panel.getByRole('navigation', { name: 'Project', exact: true })).toHaveCount(0);
  await expect(page.locator('.has-study-side-panel')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.getByRole('button', { name: 'Study controls' })).toHaveCount(0);
  expect(await stage.boundingBox()).toEqual(bounds);
  const panelBounds = await panel.boundingBox();
  expect(panelBounds!.x).toBe(bounds!.width + 12);
  expect(panelBounds!.y).toBe(12);
  expect(panelBounds!.x + panelBounds!.width).toBe(await page.evaluate(() => innerWidth - 12));
  expect(panelBounds!.y + panelBounds!.height).toBe(await page.evaluate(() => innerHeight - 12));
  await expect(panel.getByLabel('Split view', { exact: true })).toHaveCount(0);
  const split = page.getByRole('group', { name: 'Local view controls' }).getByRole('button', { name: 'Split view', exact: true });
  await split.click();
  await expect(page.getByText('Current', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/component=side-panel.*coastSplit=1/);
  await page.reload();
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('side-panel.png') });
  await page.getByRole('link', { name: 'All components' }).click();
  await expect(page.locator('.has-study-side-panel')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Project', exact: true })).toBeVisible();
  await expect(page.getByText('Preview settings', { exact: true })).toBeVisible();
});

test('narrow Lowlands keeps the inset panel below the original viewport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const stage = page.locator('.p-stage');
  await page.goto('/#/ui');
  const bounds = await stage.boundingBox();
  await page.goto('/#/lowlands');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(panel).toBeVisible();
  await expect(page.locator('.has-study-side-panel')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  expect(await stage.boundingBox()).toEqual(bounds);
  const panelBounds = await panel.boundingBox();
  expect(panelBounds!.x).toBe(12);
  expect(panelBounds!.y).toBeCloseTo(bounds!.height + 12);
  await expect(page.getByRole('button', { name: 'Study controls' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fit', exact: true })).toBeInViewport();
  await expect(panel.locator('.p-settings')).toHaveCount(0);
  await panel.locator('.p-panel-scroll').evaluate(scroll => { scroll.scrollTop = scroll.scrollHeight; });
  await expect(page.getByRole('complementary', { name: 'Development updates' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('side-panel-narrow.png') });
  await page.goto('/#/lowlands?seed=invalid');
  await expect(page.getByRole('alert')).toContainText('Island seed must be a whole number');
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`zoomed terrain shows through the panel inset at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/#/lowlands?seed=236098&view=1&coastView=oblique');
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    const stage = page.locator('.p-stage');
    const bounds = (await stage.boundingBox())!;
    const panel = page.getByRole('complementary', { name: 'Study controls' });
    const panelBounds = (await panel.boundingBox())!;
    const clip = viewport.width > 700
      ? { x: Math.ceil(bounds.width) + 2, y: 120, width: 7, height: 100 }
      : { x: 25, y: Math.ceil(bounds.height) + 2, width: 100, height: 7 };
    async function terrainPixels(): Promise<number> {
      const png = await page.screenshot({ clip });
      return page.evaluate(async data => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 90) count++;
        return count;
      }, png.toString('base64'));
    }
    expect(await terrainPixels()).toBe(0);
    const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
    for (let i = 0; i < 8; i++) await zoom.click();
    expect(await terrainPixels()).toBeGreaterThan(0);
    expect(await stage.boundingBox()).toEqual(bounds);
    expect(await panel.boundingBox()).toEqual(panelBounds);
    expect(await panel.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.x + 8, rect.y + 8));
    })).toBe(true);
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    expect(await terrainPixels()).toBe(0);
  });
}
