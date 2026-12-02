import { expect, test, type Page } from '@playwright/test';

interface Island {
  seed: number; generationCount: number; visible: boolean; view: number;
  camera: { zoom: number; x: number; y: number };
  triangles: number; heightComposition: number[]; ascents: unknown;
  sun: { intensity: number }; cliffSettings?: { height: number };
}
interface Snapshot extends Island { islands: Island[]; cachedIslands: number; studyView: string }
const snapshot = (page: Page) => page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
const routes = (process.env.STUDY_ROUTES ?? '/style,/island').split(',');

for (const route of routes) {
  test(`${route}: hidden views stop their active animation clock`, async ({ page }) => {
    await page.goto(`/#${route}?seed=902479&mainRoad=0&clouds=0&water=animated&foliage=0&studyView=grid`);
    await expect(page.locator('[data-ready="true"]')).toBeVisible();
    const peer = page.locator('.study-cell').nth(1).locator('[data-island-surface]');
    const started = Number(await peer.getAttribute('data-water-time'));
    await expect.poll(async () => Number(await peer.getAttribute('data-water-time'))).toBeGreaterThan(started);
    await page.getByRole('button', { name: 'One island', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Four islands', exact: true })).toBeEnabled();
    const stopped = await peer.getAttribute('data-water-time');
    await page.waitForTimeout(500);
    expect(await peer.getAttribute('data-water-time')).toBe(stopped);
    await page.getByRole('button', { name: 'Four islands', exact: true }).click();
    await expect(page.getByRole('button', { name: 'One island', exact: true })).toBeEnabled();
    await expect.poll(async () => Number(await peer.getAttribute('data-water-time'))).toBeGreaterThan(Number(stopped));
    expect((await snapshot(page)).generationCount).toBe(4);
  });
  test(`${route}: retained layout, settings, cameras, gestures, bounds and URL`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/#${route}?seed=902479&mainRoad=0&clouds=0&water=still&cloudMotion=still&foliage=0`);
    await expect(page.locator('[data-ready="true"]')).toBeVisible();
    await expect(page).toHaveTitle(route === '/style' ? 'Style' : route === '/textures' ? 'Textures' : route === '/uplands-material' ? 'Cliff material' : 'Island Explorer');
    const one = page.getByRole('button', { name: 'One island', exact: true });
    const four = page.getByRole('button', { name: 'Four islands', exact: true });
    await expect(one).toHaveAttribute('aria-pressed', 'true');
    const initial = await snapshot(page);
    expect(initial.generationCount).toBe(1);
    expect(initial.cachedIslands).toBe(1);
    const first = page.locator('.study-cell').first();
    const frame = first.locator('.landform-canvas-frame');
    await first.locator('[data-island-surface]').evaluate(node => { node.setAttribute('data-retained-test', 'same'); });
    await expect(first.locator('.landform-figure > .view-hud-seed')).toHaveText('Seed 902479');
    await expect(first.locator('.study-viewport-strip')).toHaveCount(0);
    const dock = page.locator('.study-view-dock');
    await expect(dock.getByRole('button', { name: 'Four islands', exact: true }).locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await dock.getByRole('button', { name: 'Zoom in', exact: true }).click();
    expect((await snapshot(page)).camera.zoom).toBeCloseTo(1.25);
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2 + 20);
    await expect(frame).toHaveAttribute('data-dragging', 'true');
    await page.mouse.up();
    const singleCamera = (await snapshot(page)).camera;
    expect(singleCamera.x).toBeGreaterThan(0);
    await four.click();
    await expect(page.getByRole('button', { name: 'Generate four random islands', exact: true })).toBeEnabled();
    let current = await snapshot(page);
    expect(current.generationCount).toBe(4);
    expect(current.cachedIslands).toBe(4);
    expect(current.islands[0].triangles).toBe(initial.triangles);
    expect(current.islands[0].heightComposition).toEqual(initial.heightComposition);
    expect(current.islands[0].ascents).toEqual(initial.ascents);
    const cells = page.locator('.study-cell');
    await expect(cells).toHaveCount(4);
    expect(current.islands.every(island => island.visible)).toBe(true);
    await cells.nth(1).getByRole('button', { name: 'Zoom in', exact: true }).click();
    expect((await snapshot(page)).islands[1].camera.zoom).toBeCloseTo(1.25);
    expect((await snapshot(page)).islands[0].camera.zoom).toBe(1);
    await cells.nth(1).getByRole('button', { name: 'Rotate island right', exact: true }).click();
    await expect(cells.nth(1).locator('[data-island-surface]')).toHaveAttribute('data-turning', 'false');
    expect((await snapshot(page)).islands[0].view).toBe(initial.view);
    const gridCamera = (await snapshot(page)).islands[1].camera;
    const materialImages = await cells.locator('.island-orbit-canvas').evaluateAll(nodes =>
      nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
    await one.click();
    await expect(four).toBeEnabled();
    current = await snapshot(page);
    expect(current.camera).toEqual(singleCamera);
    expect(current.islands.slice(1).every(island => !island.visible)).toBe(true);
    const hiddenTime = await cells.nth(1).locator('[data-island-surface]').getAttribute('data-water-time');
    if (route === '/uplands-material') {
      await page.locator('[data-cliff-setting="height"]').fill('0.3');
      await page.locator('[data-cliff-setting="height"]').dispatchEvent('input');
      await expect.poll(async () => (await snapshot(page)).islands[1].cliffSettings?.height).toBe(0.3);
    } else if (route === '/island') {
      await page.getByRole('slider', { name: 'Sun intensity', exact: true }).fill('1.5');
      await page.getByRole('slider', { name: 'Sun intensity', exact: true }).dispatchEvent('input');
      await expect.poll(async () => (await snapshot(page)).islands[1].sun.intensity).toBe(1.5);
    } else {
      const slider = route === '/style' ? page.getByRole('slider', { name: 'Contrast', exact: true })
        : page.locator('[data-texture-setting="patchStrength"]');
      await slider.fill(route === '/style' ? '1.2' : '0.5');
      await slider.dispatchEvent('input');
      await expect(page).toHaveURL(route === '/style' ? /styleContrast=1.2/ : /texturePatchStrength=0.5/);
    }
    await page.waitForTimeout(300);
    expect(await cells.nth(1).locator('[data-island-surface]').getAttribute('data-water-time')).toBe(hiddenTime);
    await four.click();
    await expect(one).toBeEnabled({ timeout: 90000 });
    current = await snapshot(page);
    expect(current.generationCount).toBe(4);
    expect(current.islands[1].camera).toEqual(gridCamera);
    const updatedImages = await cells.locator('.island-orbit-canvas').evaluateAll(nodes =>
      nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
    expect(updatedImages.every((image, index) => image !== materialImages[index])).toBe(true);
    await expect(first.locator('[data-retained-test="same"]')).toHaveCount(1);
    const gridFrame = cells.nth(1).locator('.landform-canvas-frame');
    await gridFrame.focus();
    for (let i = 0; i < 30; i++) await gridFrame.press('+');
    expect((await snapshot(page)).islands[1].camera.zoom).toBe(6);
    await gridFrame.dispatchEvent('wheel', { deltaMode: 0, deltaX: 15, deltaY: 10, bubbles: true, cancelable: true });
    const panned = (await snapshot(page)).islands[1].camera;
    expect(panned.zoom).toBe(6);
    expect(panned.x).not.toBe(gridCamera.x);
    await gridFrame.dispatchEvent('wheel', { deltaMode: 0, deltaX: 1000000, deltaY: 1, bubbles: true, cancelable: true });
    const bounded = (await snapshot(page)).islands[1].camera;
    expect(Math.abs(bounded.x)).toBeLessThan(10000);
    const remainsVisible = await gridFrame.evaluate(node => {
      const frame = node.getBoundingClientRect(), content = node.querySelector('canvas')!.getBoundingClientRect();
      return content.right > frame.left && content.left < frame.right && content.bottom > frame.top && content.top < frame.bottom;
    });
    expect(remainsVisible).toBe(true);
    await gridFrame.press('0');
    expect((await snapshot(page)).islands[1].camera).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(await page.locator('.p-panel').evaluate(node => {
      const wheel = new WheelEvent('wheel', { deltaY: 20, cancelable: true, bubbles: true });
      node.dispatchEvent(wheel);
      return wheel.defaultPrevented;
    })).toBe(false);
    const rect = (await gridFrame.boundingBox())!;
    await gridFrame.dispatchEvent('wheel', {
      deltaMode: 0, deltaY: -120, clientX: rect.x + rect.width * 0.75,
      clientY: rect.y + rect.height / 2, bubbles: true, cancelable: true,
    });
    const anchored = (await snapshot(page)).islands[1].camera;
    expect(anchored.zoom).toBeGreaterThan(1);
    expect(anchored.x).toBeLessThan(0);
    await gridFrame.dispatchEvent('wheel', { deltaY: -10, ctrlKey: true, bubbles: true, cancelable: true });
    expect((await snapshot(page)).islands[1].camera.zoom).toBeGreaterThan(anchored.zoom);
    await cells.nth(1).getByRole('button', { name: 'Fit', exact: true }).click();
    expect((await snapshot(page)).islands[1].camera).toEqual({ zoom: 1, x: 0, y: 0 });
    await page.setViewportSize({ width: 420, height: 860 });
    await expect(four).toBeVisible();
    await expect(one).toBeVisible();
    const widths = await one.evaluate(node => [node.getBoundingClientRect().width, node.nextElementSibling!.getBoundingClientRect().width]);
    expect(Math.abs(widths[0] - widths[1])).toBeLessThan(1);
    const narrow = await gridFrame.boundingBox();
    expect(narrow!.width).toBeGreaterThan(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/shared-study/${route.slice(1)}-narrow.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.screenshot({ path: `test-results/shared-study/${route.slice(1)}-desktop.png` });
    const oldSeeds = (await snapshot(page)).islands.map(island => island.seed);
    await page.getByRole('button', { name: 'Generate four random islands', exact: true }).click();
    await expect(one).toBeEnabled({ timeout: 90000 });
    current = await snapshot(page);
    expect(current.generationCount).toBe(8);
    expect(new Set(current.islands.map(island => island.seed)).size).toBe(4);
    expect(current.islands.every(island => !oldSeeds.includes(island.seed))).toBe(true);
    await expect(page).toHaveURL(/studyView=grid/);
    const savedSeeds = current.islands.map(island => island.seed);
    await page.reload();
    await expect(page.locator('[data-ready="true"]')).toBeVisible();
    expect((await snapshot(page)).islands.map(island => island.seed)).toEqual(savedSeeds);
    expect((await snapshot(page)).generationCount).toBe(4);
    expect(errors).toEqual([]);
  });
}
