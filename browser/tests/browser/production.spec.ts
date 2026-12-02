import { expect, test } from '@playwright/test';

test('favicon uses only the rabbit head without distorting its pixels', async ({ page }) => {
  await page.goto('./');
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute('sizes', '64x64');
  const result = await icon.evaluate(async element => {
    if (!(element instanceof HTMLLinkElement)) throw new Error('Favicon link is missing');
    const head = new Image();
    head.src = element.href;
    const rabbit = new Image();
    rabbit.src = new URL('rabbit.png', element.href).href;
    await Promise.all([head.decode(), rabbit.decode()]);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas context is unavailable');
    context.imageSmoothingEnabled = false;
    context.drawImage(rabbit, 0, 0, 18, 19, 5, 3, 54, 57);
    const expected = context.getImageData(0, 0, 64, 64).data;
    context.clearRect(0, 0, 64, 64);
    context.drawImage(head, 0, 0);
    const actual = context.getImageData(0, 0, 64, 64).data;
    return {
      size: [head.naturalWidth, head.naturalHeight],
      matchesCrop: actual.every((value, index) => value === expected[index]),
    };
  });
  expect(result).toEqual({ size: [64, 64], matchesCrop: true });
});

test('production Home and every explorer family run from a project subpath', async ({ page }) => {
  const errors: string[] = [];
  const failures: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => failures.push(request.url()));
  page.on('response', response => {
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', request => requests.push(request.url()));
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'a long table', exact: true })).toBeVisible();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.p-home-directory h2')).toHaveText(['V3', 'V2', 'V1', 'Shared']);
  await expect(page.locator('.p-home-card')).toHaveCount(14);
  await expect(page.locator('.p-home-card img')).toHaveCount(14);
  await expect(page.locator('.p-home-card img').first()).toBeVisible();
  await expect(page.locator('aside[data-parallel-preview]')).toHaveCount(0);
  expect(await page.evaluate(() => Object.hasOwn(window, '__longTable'))).toBe(false);
  for (const mode of ['play', 'island', 'character', 'foliage', 'navigation', 'ui']) {
    await page.goto(`./#/${mode}?paused=1`);
    await expect(page.locator('.pilot')).toHaveAttribute('data-route', mode);
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('.p-stage canvas:visible').first()).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
    await page.goto('./#/');
    await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  }
  await page.goto('./#/foraging');
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'foliage');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  expect(await page.evaluate(() => Object.hasOwn(window, '__longTable'))).toBe(false);
  const resources = requests.filter(url => /\.(?:js|css|png|jpg)(?:\?|$)/.test(url));
  expect(resources.every(url => new URL(url).pathname.startsWith('/a-long-table/'))).toBe(true);
  expect(failures).toEqual([]);
  expect(errors).toEqual([]);
});

const studyEntries = [
  ['Base Shapes V3', 'sculpting', '', ''],
  ['Base Shapes and Water', 'terrain', '#/base', 'base'],
  ['Lighting', 'lighting', '#/lighting', 'lighting'],
  ['Upland Shapes', 'terrain', '#/uplands', 'uplands'],
  ['Textures', 'textures', '#/textures', 'textures'],
  ['Uplands Materials', 'terrain', '#/uplands-material', 'uplands-material'],
  ['Benches', 'benches', '#/benches', 'benches'],
  ['Opposing Cliffs', 'benches', '#/benches?benchLayout=opposing', 'benches'],
  ['Paths', 'benches', '#/paths', 'paths'],
  ['Style', 'style', '#/style', 'style'],
] as const;

for (const [label, app, hash, route] of studyEntries) {
  test(`${label} opens directly from the gallery under the project subpath`, async ({ page }) => {
    await page.goto('./#/');
    const link = page.getByRole('link', { name: label, exact: true });
    await expect(link).toHaveAttribute('href', `./studies/${app}/index.html${hash}`);
    const dest = new URL((await link.getAttribute('href'))!, page.url());
    expect(dest.origin).toBe(new URL(page.url()).origin);
    expect(dest.pathname).toBe(`/a-long-table/studies/${app}/index.html`);
    await link.click();
    await expect(page).toHaveURL(dest.href);
    if (route) {
      await expect(page.locator('.pilot')).toHaveAttribute('data-route', route);
      await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    }
    await expect(page.locator(route === 'paths' ? 'svg.paths-island' : 'canvas:visible').first()).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
  });
}

test.describe('Card Placement V2', () => {
  test.use({ viewport: { width: 1600, height: 920 }, deviceScaleFactor: 1 });
  const examples = [
    { seed: 213952, view: 'oblique', islet: [278, 322], banks: [[430, 396]] },
    { seed: 213952, view: 'plan', islet: [285, 468], banks: [[391, 469]] },
    { seed: 293912, view: 'oblique', islet: [383, 222], banks: [[455, 315], [923, 551]] },
    { seed: 293912, view: 'plan', islet: [244, 328], banks: [[335, 330], [864, 410]] },
  ] as const;
  for (const { seed, view, islet, banks } of examples) {
    test(`ignores touching islets for seed ${seed} in ${view}`, async ({ page }) => {
      await page.goto(`./studies/card-placement/index.html#/card-placement?seed=${seed}&view=0&coastView=${view}&cardDensity=160`);
      const scene = page.getByRole('img', { name: 'Card Placement Lowlands' });
      await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
      await expect(scene).toHaveAttribute('data-card-grid-cells', /^[1-9]\d*$/);
      for (const [x, y] of banks) {
        await page.mouse.move(x, y);
        await expect(scene).toHaveAttribute('data-card-hover', /^[1-9]\d*$/);
      }
      await page.mouse.move(islet[0], islet[1]);
      await expect(scene).toHaveAttribute('data-card-hover', '0');
    });
  }

  test('click fits more targets into the same local area without shifting distant targets', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./studies/card-placement/index.html#/card-placement?seed=293912&view=0&coastView=oblique&cardDensity=160&cardPinch=66&cardPinchReach=100&cardPinchFalloff=25');
    const scene = page.getByRole('img', { name: 'Card Placement Lowlands' });
    await expect(scene).toHaveAttribute('data-card-grid-cells', /^[1-9]\d*$/);
    async function targets(x0: number, x1: number, y: number) {
      const ids: string[] = [];
      for (let x = x0; x <= x1; x += 8) {
        await page.mouse.move(x, y);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        ids.push((await scene.getAttribute('data-card-hover'))!);
      }
      return ids;
    }
    const near = await targets(510, 590, 330);
    const distant = await targets(868, 900, 520);
    await page.mouse.click(550, 330);
    await expect(scene).toHaveAttribute('data-card-motion', 'settled');
    const tightened = await targets(510, 590, 330);
    expect(tightened).not.toContain('0');
    expect(new Set(tightened).size).toBeGreaterThan(new Set(near).size);
    expect(await targets(868, 900, 520)).toEqual(distant);

    const focus = (await scene.getAttribute('data-card-focus'))!;
    const bakes = (await scene.getAttribute('data-card-grid-bakes'))!;
    await page.getByRole('slider', { name: 'Pinch', exact: true }).fill('0');
    await expect(page).toHaveURL(/[?&]cardPinch=0(?:&|$)/);
    expect(await targets(510, 590, 330)).toEqual(near);
    await expect(scene).toHaveAttribute('data-card-focus', focus);
    await expect(scene).toHaveAttribute('data-card-grid-bakes', bakes);
    await page.getByRole('slider', { name: 'Reach', exact: true }).fill('130');
    await page.getByRole('slider', { name: 'Falloff', exact: true }).fill('55');
    await page.reload();
    await expect(page.getByRole('slider', { name: 'Pinch', exact: true })).toHaveValue('0');
    await expect(page.getByRole('slider', { name: 'Reach', exact: true })).toHaveValue('130');
    await expect(page.getByRole('slider', { name: 'Falloff', exact: true })).toHaveValue('55');
    await page.getByRole('button', { name: 'Reset grid' }).click();
    const defaults = { Density: '298', Pinch: '40', Reach: '150', Falloff: '100' };
    for (const [name, value] of Object.entries(defaults)) {
      await expect(page.getByRole('slider', { name, exact: true })).toHaveValue(value);
    }
    await expect(page).not.toHaveURL(/[?&]card(?:Density|Pinch(?:Reach|Falloff)?)=/);
    await page.reload();
    for (const [name, value] of Object.entries(defaults)) {
      await expect(page.getByRole('slider', { name, exact: true })).toHaveValue(value);
    }
  });

  test('clicks redirect the grid without rebuilding it, while water and drags leave focus alone', async ({ page }) => {
    await page.goto('./studies/card-placement/index.html#/card-placement?seed=293912&view=0&coastView=oblique&cardDensity=160');
    const scene = page.getByRole('img', { name: 'Card Placement Lowlands' });
    await expect(scene).toHaveAttribute('data-card-grid-cells', /^[1-9]\d*$/);
    const cells = (await scene.getAttribute('data-card-grid-cells'))!;
    const bakes = (await scene.getAttribute('data-card-grid-bakes'))!;
    await page.mouse.click(455, 315);
    await expect(scene).toHaveAttribute('data-card-focus', /^\d+(\.\d+)?,\d+(\.\d+)?$/);
    const first = await scene.getAttribute('data-card-focus');
    await page.mouse.click(465, 321);
    await expect(scene).not.toHaveAttribute('data-card-focus', first!);
    await expect(scene).toHaveAttribute('data-card-motion', 'settled');
    const second = (await scene.getAttribute('data-card-focus'))!;
    await page.mouse.click(383, 222); // Detached islet.
    await page.mouse.click(120, 400); // Water.
    await expect(scene).toHaveAttribute('data-card-focus', second);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.mouse.click(455, 315);
    await expect(scene).toHaveAttribute('data-card-focus', first!);
    await expect(scene).toHaveAttribute('data-card-motion', 'settled');
    await page.mouse.move(455, 315);
    await page.mouse.down();
    await page.mouse.move(510, 335, { steps: 4 });
    await page.mouse.up();
    await expect(scene).toHaveAttribute('data-card-focus', first!);
    await expect(scene).toHaveAttribute('data-card-grid-cells', cells);
    await expect(scene).toHaveAttribute('data-card-grid-bakes', bakes);
    await page.getByRole('button', { name: 'Reset grid' }).click();
    await expect(scene).toHaveAttribute('data-card-motion', 'idle');
    await expect(scene).not.toHaveAttribute('data-card-focus', /.+/);
  });
});

test('Lighting keeps the coastal scene fixed while the sun controls change the render', async ({ page }) => {
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&waveMotion=still&cloudMotion=still&seaFog=off&waves=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page).toHaveTitle('Lighting');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  await expect(panel.getByRole('slider')).toHaveCount(11);
  await expect(panel.getByRole('checkbox')).toHaveCount(1);
  await expect(panel.getByRole('combobox', { name: 'Terrain shadows' })).toHaveCount(1);
  await expect(panel.getByRole('combobox', { name: 'Light color' })).toHaveCount(1);
  await expect(panel.getByRole('button')).toHaveCount(1);
  await expect(panel.locator('details, input:not([type=range]):not([type=checkbox])')).toHaveCount(0);
  await expect(scene).toHaveAttribute('data-cliff-mode', 'volume');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  const before = await scene.evaluate((node: HTMLCanvasElement) => ({
    image: node.toDataURL(), terrain: node.dataset.terrainBakes, surf: node.dataset.surfBakes,
    reflection: node.dataset.reflectionBakes, launches: Number(node.dataset.surfLaunches),
  }));
  expect(before.launches).toBeGreaterThan(0);
  expect(before.reflection).toBe('1');
  const direction = panel.getByRole('slider', { name: 'Sun direction' });
  await direction.fill('70');
  await expect(page).toHaveURL(/[?&]sunAzimuth=70(?:&|$)/);
  expect(await scene.evaluate((node: HTMLCanvasElement, original) => node.toDataURL() === original, before.image)).toBe(false);
  await expect(scene).toHaveAttribute('data-terrain-bakes', before.terrain!);
  await expect(scene).toHaveAttribute('data-surf-bakes', before.surf!);
  await expect(scene).toHaveAttribute('data-reflection-bakes', '1');
  await page.reload();
  await expect(direction).toHaveValue('70');
  const enabled = panel.getByRole('checkbox', { name: 'Sun lighting' });
  await enabled.uncheck();
  await expect(direction).toBeDisabled();
  await enabled.check();
  await panel.getByRole('button', { name: 'Reset sun' }).click();
  await expect(direction).toHaveValue('230');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(page.getByRole('alert')).toBeHidden();
  await panel.getByRole('link', { name: 'Home' }).click();
  const card = page.getByRole('link', { name: 'Lighting', exact: true });
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.locator('img').evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(808);
});

test('Lighting bounce adds local reflected light without changing the open water', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902486&waveMotion=still&cloudMotion=still&sunAzimuth=235&sunElevation=24&sunIntensity=1.35&skyFill=0.4&shadowMode=contact&shadowSoftness=3&sunWarmth=1&skyCoolness=0.75&aoStrength=65&aoMultiplier=3');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const bounce = page.getByRole('slider', { name: 'Bounce strength' });
  const image = () => scene.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const openWater = () => page.screenshot({ scale: 'css', clip: { x: 450, y: 680, width: 160, height: 75 } });
  await expect(bounce).toHaveValue('0');
  const off = await image(), water = await openWater();
  await bounce.fill('100');
  await expect(scene).toHaveAttribute('data-bounce-strength', '1');
  await expect(page).toHaveURL(/[?&]bounceStrength=100(?:&|$)/);
  const lift = await scene.evaluate(async (canvas: HTMLCanvasElement, src) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.canvas.width = canvas.width;
    ctx.canvas.height = canvas.height;
    const original = new Image();
    original.src = src;
    await original.decode();
    ctx.drawImage(original, 0, 0);
    const off = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.drawImage(canvas, 0, 0);
    const on = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let lifted = 0;
    for (let i = 0; i < off.length; i += 4) if (on[i] - off[i] > 4) lifted++;
    return lifted;
  }, off);
  expect(lift).toBeGreaterThan(30);
  expect(await openWater()).toEqual(water);
  for (const layer of ['ao', 'shadow', 'terrain', 'surf', 'reflection']) {
    await expect(scene).toHaveAttribute(`data-${layer}-bakes`, '1');
  }
  await bounce.fill('0');
  expect(await image()).toBe(off);
  await bounce.fill('65');
  await page.reload();
  await expect(bounce).toHaveValue('65');
  await page.getByRole('slider', { name: 'Sun intensity' }).fill('0');
  await expect(bounce).toBeDisabled();
  await expect(scene).toHaveAttribute('data-bounce-strength', '0');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Lighting AO affects exposed terrain sky fill independently of the sun and water', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&waveMotion=still&cloudMotion=still&sunAzimuth=235&sunElevation=24&sunIntensity=1.35&skyFill=0.4&shadowMode=contact&shadowSoftness=3&sunWarmth=1&skyCoolness=0.75');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const ambient = page.getByRole('slider', { name: 'AO strength' });
  const multiplier = page.getByRole('slider', { name: 'AO multiplier' });
  const image = () => scene.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const openWater = () => page.screenshot({ scale: 'css', clip: { x: 450, y: 680, width: 160, height: 75 } });
  await expect(ambient).toHaveValue('0');
  await expect(multiplier).toHaveValue('1');
  await expect(multiplier).toBeDisabled();
  await expect(scene).not.toHaveAttribute('data-ao-bakes', /.+/);
  const off = await image(), water = await openWater();
  await ambient.fill('100');
  await expect(scene).toHaveAttribute('data-ao-strength', '1');
  await expect(scene).toHaveAttribute('data-ao-bakes', '1');
  expect(await image()).not.toBe(off);
  expect(await openWater()).toEqual(water);
  await ambient.fill('0');
  expect(await image()).toBe(off);
  await ambient.fill('65');
  await expect(page).toHaveURL(/[?&]aoStrength=65(?:&|$)/);
  const originalAo = await image();
  await multiplier.fill('3');
  await expect(page).toHaveURL(/[?&]aoMultiplier=3(?:&|$)/);
  await expect(scene).toHaveAttribute('data-ao-strength', '1.95');
  expect(await image()).not.toBe(originalAo);
  expect(await openWater()).toEqual(water);
  await multiplier.fill('1');
  expect(await image()).toBe(originalAo);
  await multiplier.fill('3');
  await ambient.fill('0');
  expect(await image()).toBe(off);
  await expect(multiplier).toBeDisabled();
  await ambient.fill('65');
  await page.getByRole('slider', { name: 'Sun direction' }).fill('220');
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(scene).toHaveAttribute('data-view', '1');
  await expect(scene).toHaveAttribute('data-ao-bakes', '1');
  await expect(scene).toHaveAttribute('data-terrain-bakes', '1');
  await page.getByRole('slider', { name: 'Sky fill' }).fill('0');
  await expect(ambient).toBeDisabled();
  await expect(multiplier).toBeDisabled();
  await expect(scene).toHaveAttribute('data-ao-strength', '0');
  await expect(ambient).toHaveValue('65');
  await page.getByRole('slider', { name: 'Sky fill' }).fill('0.4');
  await expect(scene).toHaveAttribute('data-ao-strength', '1.95');
  await page.reload();
  await expect(ambient).toHaveValue('65');
  await expect(multiplier).toHaveValue('3');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Lighting compares color presets without moving or rebuilding the shadows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&waveMotion=still&cloudMotion=still&sunAzimuth=235&sunElevation=24&sunIntensity=1.35&skyFill=0.4&shadowMode=contact&shadowSoftness=3');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const color = page.getByRole('combobox', { name: 'Light color' });
  const warmth = page.getByRole('slider', { name: 'Sun warmth' });
  const coolness = page.getByRole('slider', { name: 'Sky coolness' });
  const image = () => scene.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  await color.selectOption('daylight');
  const neutral = await image();
  await color.selectOption('afternoon');
  await expect(warmth).toHaveValue('1');
  await expect(coolness).toHaveValue('0.75');
  expect(await image()).not.toBe(neutral);
  await expect(page.getByRole('slider', { name: 'Sun direction' })).toHaveValue('235');
  await expect(page.getByRole('slider', { name: 'Sun elevation' })).toHaveValue('24');
  await expect(page.getByRole('slider', { name: 'Sun intensity' })).toHaveValue('1.35');
  await expect(page.getByRole('slider', { name: 'Sky fill' })).toHaveValue('0.4');
  await expect(page.getByRole('slider', { name: 'Shadow softness' })).toHaveValue('3');
  for (const layer of ['shadow', 'terrain', 'surf', 'reflection']) {
    await expect(scene).toHaveAttribute(`data-${layer}-bakes`, '1');
  }
  await coolness.fill('0.5');
  await expect(color).toHaveValue('custom');
  await page.reload();
  await expect(coolness).toHaveValue('0.5');
  await expect(color).toHaveValue('custom');
  await page.getByRole('button', { name: 'Reset sun' }).click();
  await expect(coolness).toHaveValue('0.25');
  await expect(warmth).toHaveValue('0.3');
  await expect(page.getByRole('combobox', { name: 'Terrain shadows' })).toHaveValue('contact');
});

test('Lighting compares hard and contact-hardening shadows without rebuilding the coast', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&waveMotion=still&cloudMotion=still&sunAzimuth=135&sunElevation=15');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const mode = page.getByRole('combobox', { name: 'Terrain shadows' });
  const strength = page.getByRole('slider', { name: 'Shadow strength' });
  const softness = page.getByRole('slider', { name: 'Shadow softness' });
  const image = () => scene.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'hard');
  await expect(softness).toBeDisabled();
  await expect(scene).toHaveAttribute('data-shadow-bakes', '1');
  const hard = await image();
  await mode.selectOption('off');
  await expect(strength).toBeDisabled();
  await expect(softness).toBeDisabled();
  await expect(page).toHaveURL(/[?&]terrainShadows=0(?:&|$)/);
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'off');
  const off = await image();
  const darkened = await page.evaluate(async ([a, b]) => {
    const delta = document.createElement('canvas');
    const ctx = delta.getContext('2d')!;
    const pixels = await Promise.all([a, b].map(async url => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob());
      const { width, height } = bitmap;
      delta.width = width;
      delta.height = height;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(0, 0, width, height).data;
    }));
    let darker = 0;
    for (let i = 0; i < pixels[0].length; i += 4) {
      if (pixels[1][i] - pixels[0][i] > 4) darker++;
    }
    return darker;
  }, [hard, off]);
  expect(darkened).toBeGreaterThan(100);
  await mode.selectOption('contact');
  await expect(softness).toBeEnabled();
  await softness.fill('8');
  await expect(page).toHaveURL(/[?&]shadowSoftness=8(?:&|$)/);
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'contact');
  const soft = await image();
  expect(soft).not.toBe(hard);
  await softness.fill('0');
  expect(await image()).toBe(hard);
  await softness.fill('8');
  await strength.fill('0');
  await expect(softness).toBeDisabled();
  expect(await image()).toBe(off);
  await strength.fill('1');
  expect(await image()).toBe(soft);
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(scene).toHaveAttribute('data-view', '1');
  await expect(scene).toHaveAttribute('data-shadow-bakes', '1');
  await page.getByRole('slider', { name: 'Sun direction' }).fill('40');
  await expect(scene).toHaveAttribute('data-shadow-bakes', '2');
  await expect(scene).toHaveAttribute('data-terrain-bakes', '1');
  await expect(scene).toHaveAttribute('data-source-uploads', '1');
  await expect(scene).toHaveAttribute('data-surf-bakes', '1');
  await page.reload();
  await expect(mode).toHaveValue('contact');
  await expect(softness).toHaveValue('8');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Lighting keeps exposed cliff faces lit without removing low-sun occlusion', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&view=3&waveMotion=still&cloudMotion=still&sunAzimuth=238&sunElevation=12&shadowMode=contact&shadowSoftness=7.9');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const mode = page.getByRole('combobox', { name: 'Terrain shadows' });
  const direction = page.getByRole('slider', { name: 'Sun direction' });
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  const crop = async () => (await page.screenshot({ scale: 'css', clip: { x: 10, y: 750, width: 80, height: 40 } })).toString('base64');
  async function darkenedFraction(angle: string) {
    await direction.fill(angle);
    await mode.selectOption('off');
    const off = await crop();
    await mode.selectOption('contact');
    const contact = await crop();
    return page.evaluate(async ([a, b]) => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      async function pixels(encoded: string) {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
        ctx.drawImage(bitmap, 0, 0);
        const result = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
        bitmap.close();
        return result;
      }
      const lit = await pixels(a), cast = await pixels(b);
      let rock = 0, shadow = 0;
      for (let i = 0; i < lit.length; i += 4) {
        if (lit[i] > 110 && Math.abs(lit[i] - lit[i+1]) < 10 && Math.abs(lit[i+1] - lit[i+2]) < 10) {
          rock++;
          if (lit[i] - cast[i] > 20) shadow++;
        }
      }
      return { rock, fraction: shadow / rock };
    }, [off, contact]);
  }
  const exposed = await darkenedFraction('238');
  expect(exposed.rock).toBeGreaterThan(1000);
  expect(exposed.fraction).toBeLessThan(0.12);
  const blocked = await darkenedFraction('112');
  expect(blocked.rock).toBeGreaterThan(1000);
  expect(blocked.fraction).toBeGreaterThan(0.25);
});

test('the Original Island card opens V1 without another screen', async ({ page }) => {
  await page.goto('./#/');
  await page.getByRole('link', { name: 'Original Island', exact: true }).click();
  await expect(page).toHaveURL(/#\/island\?version=v1(?:&|$)/);
  await expect(page.locator('.pilot')).toHaveAttribute('data-world-version', 'v1');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
});

test('V2 environment and its comparison render under the production project subpath', async ({ page }) => {
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
  });
  await page.goto('./#/island?version=v2&source=island&seed=12&water=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-appearance', 'environment');
  await expect(canvas).toHaveAttribute('data-grass-count', '0');
  await expect(canvas).toHaveAttribute('data-ocean', 'full-scene');
  await page.getByRole('button', { name: 'Blockout', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-appearance', 'blockout');
  await expect(canvas).toHaveAttribute('data-seed', '12');
  await page.getByRole('button', { name: 'Environment', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-appearance', 'environment');
  await expect(page.locator('.runtime, .inspector')).toHaveCount(0);
  expect(failures).toEqual([]);
});
