import { expect, test } from '@playwright/test';

test('UI Explorer previews the real View HUD with working keyboard rotation, zoom and Fit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/ui');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('link', { name: 'View HUD', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'View HUD', exact: true })).toBeVisible();
  const scene = page.getByRole('img', { name: 'Proposed coastline' });
  await expect(scene).toHaveAttribute('data-view', '0');
  const hud = page.getByRole('group', { name: 'View controls' });
  const rotate = hud.getByRole('button', { name: 'Rotate island right' });
  const rotateLeft = hud.getByRole('button', { name: 'Rotate island left' });
  await expect(rotate).toHaveAttribute('title', 'Rotate island right');
  await expect(rotateLeft).toHaveAttribute('title', 'Rotate island left');
  await expect(rotate.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  const orbitPath = await rotate.locator('svg path').getAttribute('d');
  expect(orbitPath).toBeTruthy();
  await expect(rotateLeft.locator('svg path')).toHaveAttribute('d', orbitPath!);
  await expect(rotateLeft.locator('svg path')).toHaveAttribute('transform', 'translate(20 0) scale(-1 1)');
  await rotate.focus();
  await page.keyboard.press('Enter');
  await expect(scene).toHaveAttribute('data-view', '1');
  await rotateLeft.click();
  await expect(scene).toHaveAttribute('data-view', '0');
  const before = await scene.evaluate(canvas => canvas.getBoundingClientRect().width);
  await hud.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => scene.evaluate(canvas => canvas.getBoundingClientRect().width)).toBeGreaterThan(before);
  await hud.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect.poll(() => scene.evaluate(canvas => canvas.getBoundingClientRect().width)).toBe(before);
  const dock = page.locator('.study-view-dock');
  for (const name of ['One island', 'Four islands', 'Top-down', 'Oblique', 'Fit']) {
    const button = dock.getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('title', name);
    await expect(button.locator('svg')).toHaveCount(1);
    await expect(button).toHaveText('');
    await expect(page.locator('.p-panel').getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await dock.getByRole('button', { name: 'Top-down' }).click();
  await expect(scene).toHaveAttribute('data-projection', 'plan');
  await expect(dock.getByRole('button', { name: 'Top-down' })).toHaveAttribute('aria-pressed', 'true');
  await dock.getByRole('button', { name: 'Four islands' }).click();
  await expect(page.locator('.study-cell[aria-busy="false"]')).toHaveCount(4);
  await expect(page.getByRole('img', { name: 'Proposed coastline' })).toHaveCount(4);
  await expect(dock.getByRole('button', { name: 'Four islands' })).toHaveAttribute('aria-pressed', 'true');
  await dock.getByRole('button', { name: 'Oblique' }).click();
  await expect(page.locator('canvas[data-coast="proposed"][data-projection="oblique"]')).toHaveCount(4);
  const first = page.locator('.study-cell').first();
  const second = page.locator('.study-cell').nth(1);
  const split = second.getByRole('button', { name: 'Split view', exact: true });
  await expect(split.locator('svg')).toHaveCount(1);
  await split.focus();
  await page.keyboard.press('Space');
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  await expect(second.locator('canvas[data-coast="current"]')).toBeVisible();
  await expect(first.locator('canvas[data-coast="current"]')).toBeHidden();
  expect(new URL(page.url()).hash).not.toContain('coastSplit');
  await dock.getByRole('button', { name: 'Top-down' }).click();
  await expect(second.locator('canvas[data-coast="current"]')).toHaveAttribute('data-projection', 'plan');
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  const secondView = await second.locator('[data-coast="proposed"]').getAttribute('data-view');
  await first.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(second.locator('[data-coast="proposed"]')).toHaveAttribute('data-view', secondView!);
  await dock.getByRole('button', { name: 'One island' }).click();
  await expect(dock.getByRole('button', { name: 'Fit', exact: true })).toBeVisible();
  await expect(dock.getByRole('button', { name: 'Split view', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await dock.getByRole('button', { name: 'Four islands' }).click();
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'All components' }).click();
  await expect(page.getByRole('button', { name: 'Levels', exact: true })).toBeVisible();
  await expect(hud).toHaveCount(0);
});

for (const { route, width, grid, singleRow } of [
  { route: 'lowlands?coastSplit=1', width: 1440, grid: false, singleRow: true },
  { route: 'lowlands', width: 390, grid: false, singleRow: false },
  { route: 'uplands?studyView=grid', width: 390, grid: true, singleRow: true },
  { route: 'uplands?studyView=grid', width: 720, grid: true, singleRow: false },
]) {
  test(`Shape HUD floats at ${width}px on ${route}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/#/${route}`);
    const dock = page.locator('.study-view-dock');
    await expect(dock.getByRole('button', { name: 'Four islands' })).toBeEnabled();
    await expect(page.getByRole('group', { name: 'Island camera', exact: true })).toHaveCount(grid ? 4 : 1);
    await expect(page.locator('.study-viewport-strip')).toHaveCount(0);
    const figure = page.locator('.view-hud-host').first();
    const measurements = await figure.evaluate((host, grid) => {
      const box = host.getBoundingClientRect();
      const barElement = (grid ? host.querySelector('.view-hud') : document.querySelector('.study-view-dock .view-hud'))!;
      const bar = barElement.getBoundingClientRect();
      const local = barElement.parentElement!.querySelector('.view-hud-local')?.getBoundingClientRect();
      const right = local?.right ?? bar.right;
      const seed = host.querySelector('.view-hud-seed')!;
      const style = getComputedStyle(seed);
      const targets = Array.from(barElement.querySelectorAll('button'), button => button.getBoundingClientRect());
      const steppedFaces = Array.from(barElement.querySelectorAll('button')).every(button =>
        getComputedStyle(button, '::before').clipPath.startsWith('polygon(4px 0px,') &&
        getComputedStyle(button, '::after').clipPath.startsWith('polygon(4px 0px,'));
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {
        bottomOffset: box.bottom - bar.bottom,
        seedHidden: style.display === 'none',
        centerDelta: Math.abs((bar.left + right - box.left - box.right) / 2),
        floats: bar.left > box.left && right < box.right,
        localAlongside: !local || (local.left > bar.right && Math.abs(local.bottom - bar.bottom) < 1),
        allButtonsInside: targets.length === (grid ? 5 : 9) && targets.every(target =>
          target.width >= 44 && target.height >= 44 && target.left >= bar.left && target.right <= bar.right &&
          target.top >= bar.top && target.bottom <= bar.bottom),
        steppedFaces,
        rows: new Set(targets.map(target => target.top)).size,
        clear: !hit?.closest('.view-hud'),
      };
    }, grid);
    expect(measurements.bottomOffset).toBe(12);
    expect(measurements.seedHidden).toBe(true);
    expect(measurements.centerDelta).toBeLessThan(1);
    expect(measurements.floats).toBe(true);
    expect(measurements.localAlongside).toBe(true);
    expect(measurements.allButtonsInside).toBe(true);
    expect(measurements.steppedFaces).toBe(true);
    expect(measurements.clear).toBe(true);
    if (singleRow) expect(measurements.rows).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('view-hud.png') });
  });
}
