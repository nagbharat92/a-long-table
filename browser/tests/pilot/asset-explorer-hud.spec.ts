import { expect, test } from '@playwright/test';

test('Character camera sits on the interactive scene and hides for artwork customization', async ({ page }) => {
  await page.goto('/#/character?colorSeed=42&paused=1');
  await expect(page.locator('.pilot.has-study-side-panel')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('navigation', { name: 'Project', exact: true })).toHaveCount(0);
  const stage = page.locator('.view-hud-host');
  const controls = stage.locator('.view-hud-row').getByRole('group', { name: 'Character camera' });
  const zoomOut = controls.getByRole('button', { name: 'Zoom out', exact: true });
  const zoomIn = controls.getByRole('button', { name: 'Zoom in', exact: true });
  const fit = controls.getByRole('button', { name: 'Fit view', exact: true });
  const zoom = () => page.evaluate(() => (window.__pilot!.snapshot() as { camera: { zoom: number } }).camera.zoom);
  const fitted = await zoom();
  await stage.getByLabel('Interactive rabbit rig preview').hover({ position: { x: 16, y: 16 } });
  await page.mouse.wheel(0, 100);
  await expect.poll(zoom).toBeLessThan(fitted);
  await page.keyboard.press('f');
  await expect.poll(zoom).toBe(fitted);
  await zoomOut.click();
  const zoomedOut = await zoom();
  expect(zoomedOut).toBeLessThan(fitted);
  await zoomIn.press('Enter');
  expect(await zoom()).toBeGreaterThan(zoomedOut);
  await fit.click();
  expect(await zoom()).toBe(fitted);

  const workspace = page.getByRole('group', { name: 'Character workspace' });
  await workspace.getByRole('button', { name: 'Motion' }).click();
  await expect(controls).toBeVisible();
  await expect(page.getByRole('button', { name: 'Step one frame' })).toBeVisible();
  await workspace.getByRole('button', { name: 'Customization' }).click();
  await expect(controls).toBeHidden();
  await expect(page.getByRole('region', { name: 'Character preview' })).toBeVisible();
});

test('Foliage keeps tree controls local without adding a scene toolbar', async ({ page }) => {
  await page.goto('/#/foliage?tab=trees&treeSeed=9');
  await expect(page.locator('.pilot.has-study-side-panel')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('navigation', { name: 'Project', exact: true })).toHaveCount(0);
  await expect(page.locator('.view-hud-row')).toHaveCount(0);
  await expect(page.locator('.asset-preview-row canvas')).toHaveCount(2);
  const shadows = page.getByRole('checkbox', { name: 'Cast on ground and trees' });
  await shadows.uncheck();
  await expect(shadows).not.toBeChecked();
});

test('Bush Patch keeps the URL-backed zoom range in the HUD at narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/bush-patch?seed=9&paused=true&zoom=2');
  await expect(page.locator('.pilot.has-study-side-panel')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('navigation', { name: 'Project', exact: true })).toHaveCount(0);
  const bar = page.locator('.view-hud-host .view-hud-row').getByRole('group', { name: 'Bush patch view' });
  const zoom = bar.getByRole('slider', { name: 'Zoom' });
  await expect(zoom).toHaveValue('2');
  const stage = (await page.locator('.bush-patch-stage').boundingBox())!;
  const dock = (await bar.boundingBox())!;
  expect(stage.y + stage.height).toBeLessThanOrEqual(dock.y);
  const zoomBounds = (await zoom.boundingBox())!;
  await zoom.click({ position: { x: zoomBounds.width - 4, y: zoomBounds.height / 2 } });
  await expect(zoom).toHaveValue('4');
  await zoom.press('ArrowLeft');
  await expect(zoom).toHaveValue('3.75');
  await expect(page).toHaveURL(/[?&]zoom=3\.75(?:&|$)/);
  await expect(page.locator('.p-panel').getByRole('slider', { name: 'Zoom', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export PNG', exact: true })).toBeVisible();
  await page.reload();
  await expect(zoom).toHaveValue('3.75');
});
