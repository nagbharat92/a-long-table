import { expect, test, type Page } from '@playwright/test';
import '../../src/debug';

async function open(page: Page, mode = 'island?seed=42&paused=1'): Promise<void> {
  await page.goto(`/#/${mode}`);
  await page.waitForFunction(() => window.__longTable?.ready === true);
  await expect(page.locator('.stage-loading')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeHidden();
}

test('Island is edge-to-edge and panels do not resize the scene or reset its state', async ({ page }) => {
  await open(page);
  await expect(page.locator('.runtime-header, .runtime-footer, .inspector')).toHaveCount(0);
  const before = await page.locator('canvas').boundingBox();
  expect(before).toMatchObject({ x: 0, y: 0, width: 1280, height: 850 });
  await page.evaluate(() => window.__longTable!.simulation.advance(2));
  await page.getByRole('button', { name: 'Open developer tools' }).click();
  await expect(page.getByRole('dialog', { name: 'Developer tools' })).toBeVisible();
  expect(await page.locator('canvas').boundingBox()).toEqual(before);
  await expect(page.getByRole('dialog').locator('dd').first()).toHaveText('2.0 s');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open developer tools' })).toBeFocused();
  expect(await page.evaluate(() => window.__longTable!.simulation.elapsed)).toBeCloseTo(2);
  await page.getByRole('button', { name: 'Levels', exact: true }).click();
  await page.getByRole('button', { name: 'Walkability', exact: true }).click();
  await expect(page).toHaveURL(/levels=1&paths=1/);
});

test('developer tools validate seeds without replacing the current world and reset deterministically', async ({ page }) => {
  await open(page);
  const samples = await page.evaluate(() => Array.from(window.__longTable!.world.heights.slice(1000, 1020)));
  await page.getByRole('button', { name: 'Open developer tools' }).click();
  const seed = page.getByRole('spinbutton', { name: 'Seed', exact: true });
  await seed.fill('-1');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('whole-number seed');
  await expect(seed).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => window.__longTable!.world.seed)).toBe(42);
  await seed.fill('12345');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  expect(await page.evaluate(() => window.__longTable!.world.seed)).toBe(12345);
  await expect(seed).not.toHaveAttribute('aria-invalid');
  await seed.fill('42');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await page.getByRole('button', { name: 'Reset this explorer' }).click();
  expect(await page.evaluate(() => Array.from(window.__longTable!.world.heights.slice(1000, 1020)))).toEqual(samples);
});

test('Tools is modal, traps keyboard focus and restores its trigger', async ({ page }) => {
  await open(page);
  const trigger = page.getByRole('button', { name: 'Open developer tools' });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Reset this explorer' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close developer tools' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Reset this explorer' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('UI library uses live shared controls, accessible tabs, sample counters and scoped theme previews', async ({ page }) => {
  await open(page, 'ui?seed=42&paused=1');
  const library = page.getByRole('complementary', { name: 'UI library' });
  await expect(library).toBeVisible();
  const dock = page.getByRole('group', { name: 'Island controls' });
  await library.getByRole('button', { name: 'Levels', exact: true }).click();
  await expect(dock.getByRole('button', { name: 'Levels', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await dock.getByRole('button', { name: 'Walkability', exact: true }).click();
  await expect(library.getByRole('button', { name: 'Walkability', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await library.getByRole('slider', { name: 'Sample count' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(library.getByLabel('Sample berries', { exact: true })).toHaveText('Sample berries4');
  expect(await page.evaluate(() => window.__longTable!.simulation.berries)).toBe(0);
  await expect(library.getByRole('button', { name: 'Unavailable' })).toBeDisabled();
  await library.getByRole('tab', { name: 'Controls', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(library.getByRole('tab', { name: 'Foundations', exact: true })).toBeFocused();
  await expect(library.getByRole('tabpanel', { name: 'Foundations' })).toBeVisible();
  const initialTheme = await page.locator('html').getAttribute('data-theme');
  const opposite = initialTheme === 'dark' ? 'Light' : 'Dark';
  await library.getByRole('button', { name: opposite, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', opposite.toLowerCase());
  await page.getByRole('button', { name: 'Open game menu' }).click();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  expect(await page.locator('html').getAttribute('data-theme')).toBe(initialTheme);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('scene keyboard controls and contextual feedback do not intercept text editing', async ({ page }) => {
  await open(page);
  await page.getByRole('region', { name: 'Island scene' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('group', { name: 'Island controls' }).getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('group', { name: 'Island controls' }).getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  await page.mouse.move(640, 425);
  await expect(page.getByLabel('Terrain details')).toBeVisible();
  await expect(page.getByLabel('Terrain details')).toContainText(/walkable|blocked/);
  expect((await page.getByLabel('Terrain details').boundingBox())!.height).toBeLessThan(80);
  await page.getByRole('button', { name: 'Open developer tools' }).click();
  const seed = page.getByRole('spinbutton', { name: 'Seed', exact: true });
  await seed.focus();
  await page.keyboard.press('r');
  expect(await page.evaluate(() => window.__longTable!.world.seed)).toBe(42);
});

test('paused UI stays idle, shortcuts preserve settings, and reduced motion is honored', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'island?seed=42&paused=1&levels=1&paths=1');
  await page.getByRole('region', { name: 'Island scene' }).focus();
  const mutations = await page.evaluate(async () => {
    let count = 0;
    const observer = new MutationObserver(records => { count += records.length; });
    observer.observe(document.querySelector('.game-shell')!, { attributes: true, childList: true, characterData: true, subtree: true });
    await new Promise(resolve => setTimeout(resolve, 400));
    count += observer.takeRecords().length;
    observer.disconnect();
    return count;
  });
  expect(mutations).toBe(0);
  await page.keyboard.press('r');
  expect(await page.evaluate(() => window.__longTable!.world.seed)).toBe(7961);
  await expect(page).toHaveURL(/paused=1&levels=1&paths=1/);
  await expect(page.getByRole('button', { name: 'Levels', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Walkability', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.getByRole('button', { name: 'Open developer tools' }).evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0s');
});

for (const width of [320, 390, 768]) {
  test(`game shell and library stay usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, 'ui?paused=1');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const canvas = await page.locator('canvas').boundingBox();
    expect(canvas).toMatchObject({ x: 0, y: 0, width, height: 844 });
    const controls = await page.locator('.game-hud-top button').evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }));
    for (let i = 0; i < controls.length; i++) {
      expect(controls[i].x).toBeGreaterThanOrEqual(0);
      expect(controls[i].x + controls[i].width).toBeLessThanOrEqual(width);
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i];
        const b = controls[j];
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
    }
    if (width <= 640) await page.getByRole('button', { name: 'Open UI library' }).click();
    const library = page.getByRole('complementary', { name: 'UI library' });
    await expect(library).toBeVisible();
    await library.getByRole('tab', { name: 'Layouts', exact: true }).click();
    await library.getByRole('button', { name: 'Compact', exact: true }).click();
    await expect(page.locator('.game-shell')).toHaveAttribute('data-layout', 'compact');
    await page.getByRole('button', { name: 'Close UI library' }).click();
    await page.getByRole('button', { name: 'Open developer tools' }).click();
    const tools = page.getByRole('dialog');
    const bounds = await tools.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Open developer tools' })).toBeFocused();
    expect(await page.getByRole('button', { name: 'Fit view' }).evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)?.closest('button') === element;
    })).toBe(true);
  });
}

test('invalid direct URLs show a recovery path and rapid route changes leave one renderer', async ({ page }) => {
  await page.goto('/#/island?seed=invalid');
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('whole number');
  await page.getByRole('button', { name: 'Open game menu' }).click();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '/ui'; });
  await page.waitForTimeout(10);
  await page.evaluate(() => { location.hash = '/island?paused=1'; });
  await page.waitForFunction(() => window.__longTable?.ready && window.__longTable.mode === 'island');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'UI library' })).toHaveCount(0);
});
