import { expect, test } from '@playwright/test';

test('Home organizes the demo library by version without changing the shared routes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.getByRole('heading', { name: 'a long table', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute('href', '#/play?seed=42');
  const directory = page.getByRole('navigation', { name: 'Explorers', exact: true });
  await expect(directory.getByRole('heading', { level: 2 })).toHaveText(['V3', 'V2', 'V1', 'Shared']);
  for (const [title, route] of [
    ['Character Explorer', 'character'], ['Foliage Explorer', 'foliage'],
    ['Navigation Explorer', 'navigation'],
  ]) {
    await expect(directory.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', `#/${route}`);
  }
  await expect(directory.getByRole('region', { name: 'V1', exact: true }).getByRole('link', { name: 'Original Island' })).toHaveAttribute('href', '#/demo?id=island-v1');
  await expect(directory.getByRole('region', { name: 'V3', exact: true }).getByRole('link')).toHaveCount(1);
  await expect(directory.getByRole('link', { name: 'Trees', exact: true })).toHaveCount(0);
  await expect(directory.getByRole('link', { name: 'Play', exact: true })).toHaveClass('p-home-card');
  await expect(directory.getByRole('link', { name: 'Landform study', exact: true })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Demo sections' }).getByRole('link')).toHaveCount(4);
  await expect(page.getByText('Explore the demos', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/demos and studies/)).toHaveCount(0);
  await expect(page.locator('.p-home-footer')).toHaveCount(0);
  await expect(page.getByText('Preview settings', { exact: true })).toBeHidden();
  await expect(page.getByText(/Local studies open in a new tab/)).toHaveCount(0);
  await expect(page.locator('.p-home-card img')).toHaveCount(await page.locator('.p-home-card').count());
  await expect(page.locator('.p-stage canvas')).toHaveCount(0);
  for (const image of await page.locator('.p-home-card img').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(node => node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('each study page has the correct preview and returns to its section', async ({ page }) => {
  const entries = [
    ['V3', 'Base Shapes V3', 'sculpting', ''],
    ['V2', 'Base Shapes and Water', 'terrain', '#/base'],
    ['V2', 'Textures', 'textures', '#/textures'],
    ['V2', 'Benches', 'benches', '#/benches'],
    ['V2', 'Paths', 'benches', '#/paths'],
    ['V2', 'Style', 'style', '#/style'],
  ] as const;
  for (const [group, title, app, hash] of entries) {
    await page.goto('/#/');
    await page.getByRole('navigation', { name: 'Demo sections' }).getByRole('link', { name: group, exact: true }).click();
    await page.getByRole('region', { name: group, exact: true }).getByRole('link', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeFocused();
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole('link', { name: 'Open demo' })).toHaveAttribute('href', `./studies/${app}/index.html${hash}`);
    await expect(page.getByRole('link', { name: 'Open demo' })).toHaveAttribute('target', '_blank');
    await page.getByRole('link', { name: `Back to ${group} demos` }).click();
    await expect(page.getByRole('heading', { name: group, exact: true, level: 2 })).toBeFocused();
  }
});

test('duplicate catalogue links recover to the corresponding study', async ({ page }) => {
  await page.goto('/#/demo?id=opposing-cliffs');
  await expect(page.getByRole('heading', { name: 'Benches', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Opposing Cliffs' })).toHaveAttribute('href', './studies/benches/index.html#/benches?benchLayout=opposing');
  await page.goto('/#/demo?id=water');
  await expect(page.getByRole('heading', { name: 'Base Shapes and Water', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Upland Shapes' })).toHaveAttribute('href', './studies/terrain/index.html#/uplands');
});

test('missing demo pages recover to Home', async ({ page }) => {
  await page.goto('/#/demo?id=unknown');
  await expect(page.getByRole('alert')).toContainText('That demo is not available here.');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'a long table', exact: true })).toBeVisible();
});

test('Home uses a responsive scrolling gallery with Play as a normal card', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 960 }, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/#/');
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    await page.locator('.p-stage').evaluate(node => { node.scrollTop = 0; });
    const sculpting = page.getByRole('link', { name: 'Base Shapes V3', exact: true });
    await expect(sculpting).toBeInViewport();
    await expect(page.locator('.p-panel')).toBeHidden();
    await page.locator('.p-stage').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await expect(sculpting).not.toBeInViewport();
    await expect(page.getByRole('link', { name: 'UI Explorer', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('the Play demo card opens gameplay and returns to the gallery', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'play');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.p-stage canvas')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.getByRole('heading', { name: 'V3', exact: true })).toBeVisible();
});

test('the explorer entry path returns Home without global experience tabs', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('navigation', { name: 'Explorers', exact: true }).getByRole('link', { name: /Character Explorer/ }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'character');
  await expect(page.getByRole('navigation', { name: 'Project', exact: true }).getByRole('link')).toHaveText(['Home']);
  await page.goBack();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
});

test('unknown explorers show a recoverable error rather than silently opening Play', async ({ page }) => {
  await page.goto('/#/missing');
  await expect(page.getByRole('alert')).toContainText('That explorer does not exist');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
});

test('UI Explorer uses the real shared controls, with functional scene toggles and sample data', async ({ page }) => {
  await page.goto('/#/ui');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Levels', exact: true }).click();
  await page.getByRole('button', { name: 'Paused', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Levels', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const count = page.getByRole('slider', { name: 'Sample count', exact: true });
  await count.fill('12');
  await expect(page.getByText('Sample berries 12', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Foundations', exact: true }).click();
  await expect(page.getByText('--game-active', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Layout', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Composition', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Controls', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Paused', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const before = await page.evaluate(() => window.__pilot!.snapshot() as { seed: number });
  await page.getByRole('button', { name: 'Generate island', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot!.snapshot() as { seed: number })).not.toEqual(before);
});
