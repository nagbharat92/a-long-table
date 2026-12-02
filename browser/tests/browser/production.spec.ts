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
  await expect(page.locator('.p-home-card')).toHaveCount(15);
  await expect(page.locator('.p-home-card img')).toHaveCount(15);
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
  ['Camera', 'camera', '#/camera', 'camera'],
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

test('Camera opens in one Oblique viewport with seed, camera and sea fog controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./studies/camera/index.html#/camera?seed=902479&studyView=grid&coastSplit=1');
  await expect(page.getByRole('heading', { name: 'Camera', exact: true })).toBeVisible();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('img', { name: 'Lowlands island' })).toHaveAttribute('data-projection', 'oblique');
  await expect(page.locator('.study-cell')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /split view|four islands/i })).toHaveCount(0);
  await expect(page.locator('.p-panel details[open]:visible')).toHaveCount(1);
  await expect(page.locator('.p-panel details[open] > summary')).toHaveText('Sea fog');
  await expect(page.locator('.p-panel details:not([open]) > summary:visible')).toHaveText(['Haze shape', 'Low mist shape', 'Fog timing', 'Camera motion', 'Camera lens', 'Lighting']);
  await expect(page.locator('.study-view-dock').getByRole('button', { name: /fit/i })).toBeVisible();
  const seed = page.getByRole('textbox', { name: 'Seed' });
  await expect(seed).toHaveValue('902479');
  await seed.fill('902484');
  await page.getByRole('button', { name: 'Generate from seed' }).click();
  await expect(page.getByRole('button', { name: 'Generate random island' })).toBeEnabled();
  await expect(page).toHaveURL(/seed=902484/);
  await expect(page.locator('[data-arrival]')).toHaveCount(0);
  await page.locator('.study-view-dock').getByRole('button', { name: 'Top-down' }).click();
  await expect(page.getByRole('img', { name: 'Lowlands island' })).toHaveAttribute('data-projection', 'plan');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera uses the approved Lighting V2 defaults and preserves lighting edits across generation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./studies/camera/index.html#/camera?seed=902479&seaFogHaze=75');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const uploads = await scene.getAttribute('data-source-uploads');
  await page.getByText('Lighting', { exact: true }).click();
  await expect(page.getByRole('group', { name: 'Sun position' })).toBeVisible();
  for (const [label, value] of [
    ['Where the sun is', '50'], ['Sun height', '70'], ['Direct sunlight', '1.25'],
    ['Sunlight color', '0.5'], ['Light from the sky', '0.5'], ['Sky light color', '0'],
    ['Cast shadow depth', '1'], ['Cast shadow edges', '2'], ['Recess shading', '100'],
    ['Light reflected off the ground', '0'],
  ]) await expect(page.getByRole('slider', { name: label, exact: true })).toHaveValue(value);
  await expect(page.getByRole('combobox', { name: 'Terrain shadows' })).toHaveValue('contact');
  await expect(page.getByRole('checkbox', { name: 'Sun lighting' })).toBeChecked();
  const height = page.getByRole('slider', { name: 'Sun height' });
  await height.fill('68');
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await expect(page).toHaveURL(/[?&]sunElevation=68(?:&|$)/);
  await page.getByRole('textbox', { name: 'Seed' }).fill('42');
  await page.getByRole('button', { name: 'Generate from seed' }).click();
  await expect(scene).toHaveAttribute('data-fog-transition', 'revealing');
  await expect(page).toHaveURL(/[?&]seed=42(?:&|$)/);
  await expect(height).toHaveValue('68');
  await expect(page.getByRole('slider', { name: 'Haze strength' })).toHaveValue('75');
  await page.reload();
  await page.getByText('Lighting', { exact: true }).click();
  await expect(height).toHaveValue('68');
  await page.getByRole('button', { name: 'Reset sun' }).click();
  await expect(height).toHaveValue('70');
  await expect(page.getByRole('slider', { name: 'Haze strength' })).toHaveValue('75');
});

test('Camera fog turns at the peak and settles gently without changing the saved scene', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('./studies/camera/index.html#/camera?seed=902479&cloudMotion=still&waveMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const play = page.getByRole('button', { name: 'Play fog', exact: true });
  const sliders = ['Haze strength', 'Clear-water reach', 'Low mist strength', 'Fog cover']
    .map(name => page.getByRole('slider', { name, exact: true }));
  const values = () => Promise.all(sliders.map(async slider => Number(await slider.inputValue())));
  const image = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const uploads = await scene.getAttribute('data-source-uploads');
  const url = page.url();
  const framing = await scene.getAttribute('style');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  const opening = [40, 90, 30, 0];
  expect(await values()).toEqual(opening);
  await play.evaluate((button: HTMLButtonElement) => button.click());
  expect(await values()).toEqual(opening);
  await page.clock.fastForward(100);
  expect(opening[1] - (await values())[1]).toBeGreaterThan(35);
  await page.clock.fastForward(380);
  const middle = (await values())[1];
  await page.clock.fastForward(440);
  const nearPeak = (await values())[1];
  const approaching = await image();
  expect(nearPeak).toBeLessThan(middle);
  expect(nearPeak).toBeGreaterThan(-300);
  expect(middle - nearPeak).toBeGreaterThan(nearPeak + 300);
  await page.clock.fastForward(112);
  expect(await values()).toEqual([100, -300, 100, 75]);
  const peak = await image();
  expect(peak === approaching).toBe(false);
  await page.clock.fastForward(384);
  const earlyClear = (await values())[1];
  expect(earlyClear + 300).toBeGreaterThan(180);
  expect(await image() === peak).toBe(false);
  await page.clock.fastForward(960);
  expect(opening[1] - (await values())[1]).toBeLessThan(3);
  await page.clock.fastForward(192);
  await expect(play).toBeVisible();
  expect(await values()).toEqual(opening);
  expect(page.url()).toBe(url);
  await expect(scene).toHaveAttribute('style', framing!);
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
});

test('Camera fog timing controls stay in sync and drive the next playback', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('./studies/camera/index.html#/camera?seed=902479&seaFogHaze=75');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const timing = page.locator('summary').getByText('Fog timing', { exact: true });
  await timing.click();
  const total = page.getByRole('slider', { name: 'Total time', exact: true });
  const timeIn = page.getByRole('slider', { name: 'Time in', exact: true });
  const timeOut = page.getByRole('slider', { name: 'Time out', exact: true });
  const curve = page.getByRole('combobox', { name: 'Clearing curve' });
  const play = page.getByRole('button', { name: 'Play fog', exact: true });
  const cover = page.getByRole('slider', { name: 'Fog cover', exact: true });
  await expect(total).toHaveValue('2.5');
  await expect(timeIn).toHaveValue('1');
  await expect(timeOut).toHaveValue('1.5');
  await total.fill('2.6');
  await total.fill('5');
  await expect(timeIn).toHaveValue('2');
  await expect(timeOut).toHaveValue('3');
  await total.press('End');
  await expect(timeIn).toHaveValue('15');
  await expect(timeOut).toHaveValue('15');
  await total.press('Home');
  await expect(timeIn).toHaveValue('0.2');
  await expect(timeOut).toHaveValue('0.2');
  await timeIn.fill('0.8');
  await timeOut.fill('2');
  await curve.selectOption('linear');
  await expect(total).toHaveValue('2.8');
  await expect(page).toHaveURL(/[?&]fogTimeIn=0\.8(?:&|$)/);
  await expect(page).toHaveURL(/[?&]fogTimeOut=2(?:&|$)/);
  await page.reload();
  await timing.click();
  await expect(total).toHaveValue('2.8');
  await expect(curve).toHaveValue('linear');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  await play.evaluate((button: HTMLButtonElement) => button.click());
  await page.clock.fastForward(850);
  await expect(cover).toHaveValue('75');
  await page.clock.fastForward(950);
  expect(Number(await cover.inputValue())).toBeCloseTo(38, 0);
  await page.clock.fastForward(1050);
  await expect(cover).toHaveValue('0');
  await expect(play).toBeVisible();
  await page.getByRole('button', { name: 'Reset timing' }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(total).toHaveValue('2.5');
  await expect(timeIn).toHaveValue('1');
  await expect(timeOut).toHaveValue('1.5');
  await expect(curve).toHaveValue('settle');
  await expect(page).not.toHaveURL(/fogTime(?:In|Out)|fogEaseOut/);
  await expect(page.getByRole('slider', { name: 'Haze strength' })).toHaveValue('75');
});

test('Camera custom clearing curve persists and finishes at the manual fog state', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('./studies/camera/index.html#/camera?seed=902479&cloudMotion=still&waveMotion=still&fogTimeIn=1&fogTimeOut=2&seaFogHaze=75&seaFogCover=15');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const timing = page.getByText('Fog timing', { exact: true });
  const curve = page.getByRole('combobox', { name: 'Clearing curve' });
  const x1 = page.getByRole('slider', { name: 'X1 (time)', exact: true });
  const haze = page.getByRole('slider', { name: 'Haze strength', exact: true });
  const cover = page.getByRole('slider', { name: 'Fog cover', exact: true });
  const play = page.getByRole('button', { name: 'Play fog', exact: true });
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const image = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await timing.click();
  await expect(x1).toBeHidden();
  await curve.selectOption('custom');
  await expect(x1).toHaveValue('0.12');
  await x1.press('ArrowRight');
  expect(new URL(page.url()).hash).toContain('fogEaseOut=0.13%2C0%2C0.22%2C1');
  await page.reload();
  await timing.click();
  await expect(curve).toHaveValue('custom');
  await expect(x1).toHaveValue('0.13');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  const resting = await image();
  await play.evaluate((button: HTMLButtonElement) => button.click());
  await expect(haze).toHaveValue('75');
  await expect(cover).toHaveValue('15');
  expect(await image()).toBe(resting);
  await page.clock.fastForward(1050);
  await expect(cover).toHaveValue('75');
  await page.clock.fastForward(1850);
  expect(Number(await cover.inputValue()) - 15).toBeLessThan(1);
  await page.clock.fastForward(150);
  await expect(play).toBeVisible();
  await expect(haze).toHaveValue('75');
  await expect(cover).toHaveValue('15');
  expect(await image()).toBe(resting);
});

test('Camera reduced motion previews the peak without animating or overwriting manual fog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/camera/index.html#/camera?seed=370878&seaFogHaze=75&seaFogMistSpread=50');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const haze = page.getByRole('slider', { name: 'Haze strength' });
  const show = page.getByRole('button', { name: 'Show fog peak' });
  const hide = page.getByRole('button', { name: 'Hide fog peak' });
  const url = page.url();
  await show.press('Enter');
  await expect(hide).toBeFocused();
  await expect(haze).toHaveValue('100');
  await expect(page.getByRole('slider', { name: 'Clear-water reach' })).toHaveValue('-300');
  await hide.press('Enter');
  await expect(haze).toHaveValue('75');
  await expect(page).toHaveURL(url);
  await show.press('Enter');
  await page.getByRole('slider', { name: 'Fog cover' }).press('Home');
  await expect(show).toBeVisible();
  await expect(haze).toHaveValue('75');
  await expect(page).toHaveURL(url);
});

test('Camera sea fog updates live and persists across seed changes and reloads', async ({ page }) => {
  await page.goto('./studies/camera/index.html#/camera?seed=902479');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  const modes = panel.getByRole('group', { name: 'Fog view' });
  const haze = panel.getByRole('slider', { name: 'Haze strength' });
  const reach = panel.getByRole('slider', { name: 'Clear-water reach' });
  const mist = panel.getByRole('slider', { name: 'Low mist strength' });
  const readImage = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(modes.getByRole('button', { name: 'Custom' })).toHaveAttribute('aria-pressed', 'true');
  await expect(haze).toHaveValue('40');
  await expect(reach).toHaveValue('90');
  await expect(mist).toHaveValue('30');
  const uploads = await scene.getAttribute('data-source-uploads');
  const before = await readImage();
  await haze.press('End');
  await expect(haze).toHaveValue('100');
  await expect(page).toHaveURL(/seaFogHaze=100/);
  await expect.poll(readImage).not.toBe(before);
  await modes.getByRole('button', { name: 'Pass 1' }).click();
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '1');
  await expect(reach).toBeDisabled();
  await modes.getByRole('button', { name: 'Off' }).click();
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '0');
  await expect(mist).toBeDisabled();
  await modes.getByRole('button', { name: 'Custom' }).click();
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(haze).toHaveValue('100');
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await panel.getByRole('textbox', { name: 'Seed' }).fill('902484');
  await panel.getByRole('button', { name: 'Generate from seed' }).click();
  await expect(page).toHaveURL(/seed=902484/);
  await expect(page).toHaveURL(/seaFogHaze=100/);
  await expect(haze).toHaveValue('100');
  await page.reload();
  await expect(haze).toHaveValue('100');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(page.locator('[data-arrival]')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera Reset fog restores the opening preset without moving the camera', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/camera/index.html#/camera?seed=902484&coastView=plan&view=2&seaFogHaze=75&seaFogReach=-300&seaFogMist=25&seaFogCover=80&seaFogHazeHeight=25&seaFogMistSpread=150&seaFogHazeBank=-45&seaFogMistBank=80');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  const fogView = panel.getByRole('group', { name: 'Fog view' });
  const framing = () => scene.evaluate(canvas => ({
    width: canvas.style.width, height: canvas.style.height, left: canvas.style.left, top: canvas.style.top,
  }));
  const initialFraming = await framing();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(framing).not.toEqual(initialFraming);
  const zoomedFraming = await framing();
  const uploads = await scene.getAttribute('data-source-uploads');
  await expect(panel.getByRole('slider', { name: 'Clear-water reach' })).toHaveValue('-300');
  await expect(panel.getByRole('slider', { name: 'Fog cover' })).toHaveValue('80');
  await panel.locator('summary').getByText('Haze shape', { exact: true }).click();
  await panel.locator('summary').getByText('Low mist shape', { exact: true }).click();
  const hazeHeight = panel.getByRole('group', { name: 'Haze shape' }).getByRole('slider', { name: 'Height offset' });
  const mistSpread = panel.getByRole('group', { name: 'Low mist shape' }).getByRole('slider', { name: 'Spread' });
  const hazeBank = panel.getByRole('group', { name: 'Haze shape' }).getByRole('slider', { name: 'Bank shape' });
  const mistBank = panel.getByRole('group', { name: 'Low mist shape' }).getByRole('slider', { name: 'Bank shape' });
  await expect(hazeHeight).toHaveValue('25');
  await expect(mistSpread).toHaveValue('150');
  await expect(hazeBank).toHaveAttribute('aria-valuetext', 'Banks 45%');
  await expect(mistBank).toHaveAttribute('aria-valuetext', 'Wisps 80%');
  await fogView.getByRole('button', { name: 'Off' }).click();
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '0');
  await expect(hazeHeight).toBeDisabled();
  const reset = panel.getByRole('button', { name: 'Reset fog' });
  await reset.press('Enter');
  await expect(reset).toBeFocused();
  await expect(fogView.getByRole('button', { name: 'Custom' })).toHaveAttribute('aria-pressed', 'true');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(panel.getByRole('slider', { name: 'Haze strength' })).toHaveValue('40');
  await expect(panel.getByRole('slider', { name: 'Clear-water reach' })).toHaveValue('90');
  await expect(panel.getByRole('slider', { name: 'Low mist strength' })).toHaveValue('30');
  await expect(panel.getByRole('slider', { name: 'Fog cover' })).toHaveValue('0');
  await expect(hazeHeight).toHaveValue('12');
  await expect(mistSpread).toHaveValue('93');
  const hazeShape = panel.getByRole('group', { name: 'Haze shape' });
  const mistShape = panel.getByRole('group', { name: 'Low mist shape' });
  await expect(hazeShape.getByRole('slider', { name: 'Thickness' })).toHaveValue('138');
  await expect(hazeShape.getByRole('slider', { name: 'Spread' })).toHaveValue('91');
  await expect(mistShape.getByRole('slider', { name: 'Height offset' })).toHaveValue('18');
  await expect(mistShape.getByRole('slider', { name: 'Thickness' })).toHaveValue('86');
  await expect(hazeBank).toHaveAttribute('aria-valuetext', 'Original');
  await expect(mistBank).toHaveAttribute('aria-valuetext', 'Original');
  await expect(page).not.toHaveURL(/seaFog/);
  await expect(page).toHaveURL(/seed=902484/);
  await expect(page).toHaveURL(/[?&]view=2(?:&|$)/);
  await expect(scene).toHaveAttribute('data-projection', 'plan');
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await expect.poll(framing).toEqual(zoomedFraming);
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera shapes haze and low mist independently without rebaking the scene', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const url = './studies/camera/index.html#/camera?seed=902479&cloudMotion=still&waveMotion=still';
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const image = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const controls = (name: string) => page.getByRole('group', { name, exact: true });

  for (const [layer, parameter, activeStrength, mutedLayer, mutedStrength] of [
    ['Haze shape', 'Haze', 'Haze strength', 'Low mist shape', 'Low mist strength'],
    ['Low mist shape', 'Mist', 'Low mist strength', 'Haze shape', 'Haze strength'],
  ] as const) {
    await page.goto(`${url}&seaFog${parameter}=100&seaFog${parameter === 'Haze' ? 'Mist' : 'Haze'}=0`);
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
    const uploads = await scene.getAttribute('data-source-uploads');
    await page.getByText(layer, { exact: true }).click();
    await page.getByText(mutedLayer, { exact: true }).click();
    await expect(controls(mutedLayer).getByRole('slider', { name: 'Shift X' })).toBeDisabled();
    await expect(controls(mutedLayer).getByRole('slider', { name: 'Bank shape' })).toBeDisabled();
    await expect(page.getByRole('slider', { name: mutedStrength })).toHaveValue('0');
    const before = await image();
    for (const [label, suffix, value, original] of [
      ['Shift X', 'X', '160', '0'],
      ['Shift Y', 'Y', '-160', '0'],
      ['Height offset', 'Height', '45', parameter === 'Haze' ? '12' : '18'],
      ['Thickness', 'Thickness', '250', parameter === 'Haze' ? '138' : '86'],
      ['Spread', 'Spread', '60', parameter === 'Haze' ? '91' : '93'],
    ] as const) {
      const slider = controls(layer).getByRole('slider', { name: label });
      await slider.fill(value);
      await expect(page).toHaveURL(new RegExp(`seaFog${parameter}${suffix}=${value}(?:&|$)`));
      await expect.poll(image).not.toBe(before);
      await slider.fill(original);
      await expect.poll(image).toBe(before);
    }
    const bank = controls(layer).getByRole('slider', { name: 'Bank shape' });
    await bank.press('Home');
    await expect(bank).toHaveAttribute('aria-valuetext', 'Banks 100%');
    await expect(page).toHaveURL(new RegExp(`seaFog${parameter}Bank=-100(?:&|$)`));
    await expect.poll(image).not.toBe(before);
    const broadBanks = await image();
    await bank.press('End');
    await expect(bank).toHaveAttribute('aria-valuetext', 'Wisps 100%');
    await expect(page).toHaveURL(new RegExp(`seaFog${parameter}Bank=100(?:&|$)`));
    await expect.poll(image).not.toBe(broadBanks);
    expect(await image()).not.toBe(before);
    await bank.fill('0');
    await expect.poll(image).toBe(before);
    await expect(page.getByRole('slider', { name: activeStrength })).toHaveValue('100');
    await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  }
  await controls('Low mist shape').getByRole('slider', { name: 'Shift X' }).fill('150');
  await controls('Low mist shape').getByRole('slider', { name: 'Bank shape' }).fill('70');
  await expect(page).toHaveURL(/seaFogMistX=150/);
  await page.getByRole('textbox', { name: 'Seed' }).fill('902484');
  await page.getByRole('button', { name: 'Generate from seed' }).click();
  await expect(page).toHaveURL(/seed=902484.*seaFogMistX=150|seaFogMistX=150.*seed=902484/);
  await page.reload();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByText('Low mist shape', { exact: true }).click();
  await expect(controls('Low mist shape').getByRole('slider', { name: 'Shift X' })).toHaveValue('150');
  await expect(controls('Low mist shape').getByRole('slider', { name: 'Bank shape' })).toHaveValue('70');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera Generate keeps the old island covered until the worker returns the new seed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  let releaseWorker!: () => void;
  const delayedWorker = new Promise<void>(resolve => { releaseWorker = resolve; });
  await page.route(/\/camera-island\.worker-[^/]+\.js$/, async route => {
    await delayedWorker;
    await route.continue();
  });
  try {
    await page.goto('./studies/camera/index.html#/camera?seed=902479&seaFogHaze=75&fogTimeIn=0.3&fogTimeOut=1.5&fogInAt=0.75&zoomInAt=0.4&fogOutAt=0.15');
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    const scene = page.getByRole('img', { name: 'Lowlands island' });
    const seed = page.getByRole('textbox', { name: 'Seed' });
    const uploads = Number(await scene.getAttribute('data-source-uploads'));
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
    const sampleViewportFog = () => scene.evaluate((canvas: HTMLCanvasElement) => {
      const rect = canvas.getBoundingClientRect();
      const viewport = canvas.parentElement!.getBoundingClientRect();
      const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
      const sample = document.createElement('canvas');
      sample.width = sample.height = 32;
      const ctx = sample.getContext('2d')!;
      ctx.drawImage(canvas, (viewport.left - rect.left + viewport.width * 0.1) * sx,
        (viewport.top - rect.top + viewport.height * 0.1) * sy,
        viewport.width * 0.8 * sx, viewport.height * 0.8 * sy, 0, 0, 32, 32);
      const rgba = ctx.getImageData(0, 0, 32, 32).data;
      return { scale: 1 / sx, green: Array.from(rgba).filter((_, i) => i % 4 === 1) };
    });
    await seed.fill('42');
    const startZoom = Number(await scene.getAttribute('data-zoom'));
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
    await seed.press('Enter');
    await page.clock.fastForward(32);
    await page.clock.fastForward(500);
    await expect(scene).toHaveAttribute('data-fog-transition', 'pullback');
    const pullingBack = Number(await scene.getAttribute('data-zoom'));
    expect(pullingBack).toBeLessThan(startZoom);
    expect(pullingBack).toBeGreaterThan(0.8);
    const tiltingBack = Number(await scene.getAttribute('data-tilt'));
    expect(tiltingBack).toBeGreaterThan(0);
    expect(tiltingBack).toBeLessThan(8);
    await page.clock.fastForward(350);
    await expect(scene).toHaveAttribute('data-fog-transition', 'covering');
    expect(Number(await scene.getAttribute('data-zoom'))).toBeGreaterThan(0.8);
    await page.clock.fastForward(350);
    await expect(scene).toHaveAttribute('data-fog-transition', 'covered');
    await expect(scene).toHaveAttribute('data-zoom', '0.8');
    await expect(scene).toHaveAttribute('data-tilt', '8');
    expect(await scene.evaluate((canvas: HTMLCanvasElement) => {
      const sample = document.createElement('canvas');
      sample.width = sample.height = 16;
      const ctx = sample.getContext('2d')!;
      ctx.drawImage(canvas, 0, 0, 16, 16);
      const pixels = ctx.getImageData(0, 0, 16, 16).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.abs(pixels[i] - 191) > 3 || Math.abs(pixels[i + 1] - 200) > 3 || Math.abs(pixels[i + 2] - 199) > 3) return false;
      }
      return true;
    })).toBe(true);
    await expect(scene).toHaveAttribute('data-source-uploads', String(uploads));
    await expect(page).toHaveURL(/[?&]seed=902479(?:&|$)/);
    const oldCover = await sampleViewportFog();
    expect(new Set(oldCover.green).size).toBeGreaterThan(2);
    releaseWorker();
    await expect(scene).toHaveAttribute('data-fog-transition', 'revealing');
    await expect(scene).toHaveAttribute('data-source-uploads', String(uploads + 1));
    await expect(scene).toHaveAttribute('data-zoom', '0.8');
    await expect(scene).toHaveAttribute('data-tilt', '8');
    const newCover = await sampleViewportFog();
    expect(Math.abs(newCover.scale - oldCover.scale)).toBeGreaterThan(0.1);
    const shift = oldCover.green.reduce((sum, value, i) => sum + Math.abs(value - newCover.green[i]), 0) / oldCover.green.length;
    expect(shift).toBeLessThan(0.25);
    await page.clock.fastForward(32);
    await page.clock.fastForward(250);
    await expect(scene).toHaveAttribute('data-zoom', '0.8');
    await expect(scene).toHaveAttribute('data-fog-transition', 'revealing');
    await page.clock.fastForward(1500);
    await expect(scene).not.toHaveAttribute('data-fog-transition', /.+/);
    const settling = Number(await scene.getAttribute('data-zoom'));
    expect(settling).toBeGreaterThan(0.8);
    expect(settling).toBeLessThan(1);
    const settlingTilt = Number(await scene.getAttribute('data-tilt'));
    expect(settlingTilt).toBeGreaterThan(0);
    expect(settlingTilt).toBeLessThan(8);
    await page.clock.fastForward(1100);
    await expect(scene).toHaveAttribute('data-zoom', '1');
    await expect(scene).toHaveAttribute('data-tilt', '0');
    await expect(page).toHaveURL(/[?&]seed=42(?:&|$)/);
    await expect(page.getByRole('slider', { name: 'Haze strength' })).toHaveValue('75');
    await expect(page.getByRole('alert')).toBeHidden();
  } finally { releaseWorker(); }
});

test('Camera motion controls persist and reset independently of fog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./studies/camera/index.html#/camera?seed=902479&fogTimeOut=1.8');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const section = page.getByText('Camera motion', { exact: true });
  const wide = page.getByRole('slider', { name: 'Wide framing' });
  const out = page.getByRole('slider', { name: 'Zoom-out time' });
  const settle = page.getByRole('slider', { name: 'Extra zoom-in time' });
  const wideTilt = page.getByRole('slider', { name: 'Wide tilt' });
  const closeTilt = page.getByRole('slider', { name: 'Close tilt' });
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  await section.click();
  await expect(wide).toHaveValue('80');
  await expect(out).toHaveValue('1');
  await expect(settle).toHaveValue('0.9');
  await expect(wideTilt).toHaveValue('8');
  await expect(closeTilt).toHaveValue('0');
  await wide.fill('72');
  await out.fill('0.6');
  await settle.fill('1.2');
  const uploads = await scene.getAttribute('data-source-uploads');
  const yaw = await scene.getAttribute('data-yaw');
  await wideTilt.fill('12');
  await expect(scene).toHaveAttribute('data-tilt', '0');
  await closeTilt.fill('-5');
  await expect(scene).toHaveAttribute('data-tilt', '-5');
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await expect(scene).toHaveAttribute('data-yaw', yaw!);
  await expect(scene).toHaveAttribute('data-zoom', '1');
  await page.reload();
  await section.click();
  await expect(wide).toHaveValue('72');
  await expect(out).toHaveValue('0.6');
  await expect(settle).toHaveValue('1.2');
  await expect(wideTilt).toHaveValue('12');
  await expect(closeTilt).toHaveValue('-5');
  await page.getByRole('button', { name: 'Top-down' }).click();
  await expect(closeTilt).toBeDisabled();
  await expect(scene).toHaveAttribute('data-tilt', '0');
  await page.getByRole('button', { name: 'Oblique' }).click();
  await expect(scene).toHaveAttribute('data-tilt', '-5');
  await page.getByRole('button', { name: 'Reset camera motion' }).click();
  await expect(wide).toHaveValue('80');
  await expect(out).toHaveValue('1');
  await expect(settle).toHaveValue('0.9');
  await expect(wideTilt).toHaveValue('8');
  await expect(closeTilt).toHaveValue('0');
  await expect(scene).toHaveAttribute('data-tilt', '0');
  await expect(page).toHaveURL(/[?&]fogTimeOut=1\.8(?:&|$)/);
});

test('Camera lens changes the rendered view and preserves independent settings without regenerating', async ({ page }) => {
  await page.goto('./studies/camera/index.html#/camera?seed=902479&cloudMotion=still&waveMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByText('Camera lens', { exact: true }).click();
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const image = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const projection = page.getByRole('combobox', { name: 'Projection' });
  const focal = page.getByRole('slider', { name: 'Focal length' });
  const distance = page.getByRole('slider', { name: 'Camera distance' });
  const framing = page.getByRole('slider', { name: 'Orthographic framing' });
  const cameraX = page.getByRole('slider', { name: 'Camera X', exact: true });
  const cameraY = page.getByRole('slider', { name: 'Camera Y', exact: true });
  const zoomOffset = page.getByRole('slider', { name: 'Zoom offset' });
  await expect(projection).toHaveValue('perspective');
  await expect(focal).toHaveValue('70');
  await expect(zoomOffset).toHaveValue('20');
  const initial = await image();
  await projection.selectOption('orthographic');
  await expect(focal).toBeHidden();
  const orthographic = await image();
  const uploads = await scene.getAttribute('data-source-uploads');
  await framing.fill('85');
  expect(await image()).not.toBe(orthographic);
  const scaledOrthographic = await image();
  await cameraX.fill('18');
  expect(await image()).not.toBe(scaledOrthographic);
  await cameraX.fill('0');
  await projection.selectOption('perspective');
  await expect(scene).toHaveAttribute('data-lens', 'perspective');
  await expect(focal).toHaveValue('70');
  await expect(distance).toHaveValue('100');
  const perspective = await image();
  expect(perspective).toBe(initial);
  await focal.fill('52');
  const wider = await image();
  expect(wider).not.toBe(perspective);
  await expect(distance).toHaveValue('100');
  await distance.fill('78');
  expect(await image()).not.toBe(wider);
  const near = await image();
  await cameraX.fill('35');
  const sideways = await image();
  expect(sideways).not.toBe(near);
  await cameraY.fill('-20');
  expect(await image()).not.toBe(sideways);
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await expect(focal).toHaveValue('52');
  await zoomOffset.fill('0');
  await expect(page).toHaveURL(/[?&]zoomOffset=0(?:&|$)/);
  await page.reload();
  await page.getByText('Camera lens', { exact: true }).click();
  await expect(projection).toHaveValue('perspective');
  await expect(focal).toHaveValue('52');
  await expect(distance).toHaveValue('78');
  await expect(cameraX).toHaveValue('35');
  await expect(cameraY).toHaveValue('-20');
  await expect(zoomOffset).toHaveValue('0');
  await page.getByRole('button', { name: 'Top-down' }).click();
  await expect(projection).toBeDisabled();
  await expect(cameraX).toBeDisabled();
  await expect(scene).toHaveAttribute('data-lens', 'orthographic');
  await page.getByRole('button', { name: 'Oblique' }).click();
  await expect(scene).toHaveAttribute('data-lens', 'perspective');
  await page.getByRole('button', { name: 'Reset lens' }).click();
  await expect(projection).toHaveValue('perspective');
  await expect(cameraX).toHaveValue('0');
  await expect(cameraY).toHaveValue('0');
  await expect(zoomOffset).toHaveValue('20');
  await expect(page).not.toHaveURL(/zoomOffset=/);
  expect(await image()).toBe(initial);
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera rotation guide keeps a fixed square and shows the camera-to-center line', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./studies/camera/index.html#/camera?seed=421273&view=2&cloudMotion=still&waveMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const uploads = await scene.getAttribute('data-source-uploads');
  const overlay = page.locator('.camera-rotation-outline');
  const inset = page.locator('.camera-rotation-map');
  const square = overlay.locator('polygon');
  const insetSquare = inset.locator('.camera-guide-square');
  const ray = inset.locator('.camera-guide-ray');
  await expect(overlay).toBeHidden();
  await page.getByText('Camera lens', { exact: true }).click();
  const control = page.getByRole('checkbox', { name: 'Show rotation guide' });
  await control.check();
  await expect(overlay).toBeVisible();
  await expect(inset).toHaveAccessibleName('Top-down rotation guide: camera to center');
  await expect(page).toHaveURL(/[?&]rotationGuide=1(?:&|$)/);
  const side = await inset.getAttribute('data-square-side');
  expect(Number(side)).toBeGreaterThan(0);
  const perspPoints = await square.getAttribute('points');
  expect(perspPoints?.split(' ')).toHaveLength(4);
  await expect(insetSquare).toHaveAttribute('height', (await insetSquare.getAttribute('width'))!);
  await expect(ray).toHaveAttribute('x1', (await inset.locator('.camera-guide-eye').getAttribute('cx'))!);
  await expect(ray).toHaveAttribute('y2', (await inset.locator('.camera-guide-center').getAttribute('cy'))!);
  const lineStart = await ray.getAttribute('x1');
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(scene).toHaveAttribute('data-view', '3');
  await expect(scene).toHaveAttribute('data-turning', 'false');
  await expect(square).not.toHaveAttribute('points', perspPoints!);
  await expect(ray).not.toHaveAttribute('x1', lineStart!);
  await expect(inset).toHaveAttribute('data-square-side', side!);
  await page.getByRole('button', { name: 'Top-down' }).click();
  const points = (await square.getAttribute('points'))!.split(' ').map(value => value.split(',').map(Number));
  const lengths = points.map(([x, y], i) => Math.hypot(x - points[(i + 1) % 4][0], y - points[(i + 1) % 4][1]));
  expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(0.1);
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await page.reload();
  await expect(overlay).toBeVisible();
  await page.getByText('Camera lens', { exact: true }).click();
  await expect(control).toBeChecked();
  await control.uncheck();
  await expect(overlay).toBeHidden();
  await expect(inset).toBeHidden();
  await expect(page).not.toHaveURL(/rotationGuide=/);
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera fits the square through each turn without moving the pivot or zooming', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1728, height: 997 });
  await page.goto('./studies/camera/index.html#/camera?seed=732674&view=1&cameraWide=70&cameraDistance=102&cameraY=-7&rotationGuide=1&zoomOffset=-4&cloudMotion=still&waveMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByText('Camera lens', { exact: true }).click();
  const control = page.getByRole('checkbox', { name: 'Show viewport bounds' });
  const rotation = page.getByRole('checkbox', { name: 'Show rotation guide' });
  const bounds = page.locator('.camera-viewport-outline');
  const center = page.locator('.camera-rotation-outline .camera-guide-center');
  const square = page.locator('.camera-rotation-outline .camera-guide-square');
  const zoomOffset = page.getByRole('slider', { name: 'Zoom offset' });
  await expect(bounds).toBeHidden();
  await control.check();
  await expect(page).toHaveURL(/[?&]viewportGuide=1(?:&|$)/);
  const outlineMargins = async () => {
    const rect = (await bounds.boundingBox())!;
    const outline = (await square.boundingBox())!;
    return {
      left: outline.x - rect.x, right: rect.x + rect.width - outline.x - outline.width,
      top: outline.y - rect.y, bottom: rect.y + rect.height - outline.y - outline.height,
    };
  };
  const assertCentered = async (minimumInset?: number) => {
    const rect = (await bounds.boundingBox())!;
    const { left, right, top, bottom } = await outlineMargins();
    expect(Math.abs(left - right)).toBeLessThan(3);
    expect(Math.abs(top - bottom)).toBeLessThan(3);
    if (minimumInset !== undefined) expect(Math.min(left, right, top, bottom)).toBeGreaterThan(minimumInset);
    await expect(bounds).toHaveText(`${Math.round(rect.width)} × ${Math.round(rect.height)} CSS px`);
    const dock = (await page.locator('.study-view-dock .view-hud').boundingBox())!;
    const panel = (await page.getByRole('complementary', { name: 'Side panel' }).boundingBox())!;
    expect(Math.abs(rect.y + rect.height - dock.y)).toBeLessThan(1.5);
    expect(rect.x + rect.width).toBeLessThanOrEqual(panel.x + 1);
  };
  await expect(zoomOffset).toHaveValue('-4');
  await assertCentered(20);
  const pivot = await square.evaluate(polygon => {
    const coordinates = (polygon as SVGPolygonElement).points;
    const [a, b, c, d] = Array.from({ length: 4 }, (_, i) => coordinates.getItem(i));
    const ux = c.x - a.x, uy = c.y - a.y, vx = d.x - b.x, vy = d.y - b.y;
    const t = ((b.x - a.x) * vy - (b.y - a.y) * vx) / (ux * vy - uy * vx);
    const dot = polygon.parentElement!.querySelector('circle')!;
    return {
      error: Math.hypot(dot.cx.baseVal.value - (a.x + t * ux), dot.cy.baseVal.value - (a.y + t * uy)),
      offset: Math.abs(dot.cy.baseVal.value - (Math.min(a.y, b.y, c.y, d.y) + Math.max(a.y, b.y, c.y, d.y)) / 2),
    };
  });
  expect(pivot.error).toBeLessThan(0.1);
  expect(pivot.offset).toBeGreaterThan(10);
  await zoomOffset.fill('0');
  await assertCentered(20);
  const size = () => square.evaluate(polygon => {
    const points = (polygon as SVGPolygonElement).points;
    const xs = Array.from({ length: points.length }, (_, i) => points.getItem(i).x);
    return Math.max(...xs) - Math.min(...xs);
  });
  const neutralWidth = await size();
  await zoomOffset.fill('-25');
  await expect.poll(size).toBeCloseTo(neutralWidth * 0.75, 0);
  await assertCentered();
  await zoomOffset.fill('50');
  await expect.poll(size).toBeCloseTo(neutralWidth * 1.5, 0);
  expect(await size()).toBeGreaterThan((await bounds.boundingBox())!.width);
  await assertCentered();
  await expect(page).toHaveURL(/[?&]zoomOffset=50(?:&|$)/);
  await expect(page.getByRole('slider', { name: 'Focal length' })).toHaveValue('70');
  await expect(page.getByRole('slider', { name: 'Camera distance' })).toHaveValue('102');
  await zoomOffset.fill('0');
  await page.getByRole('slider', { name: 'Camera X', exact: true }).fill('35');
  await page.getByRole('slider', { name: 'Camera Y', exact: true }).fill('-26');
  await assertCentered(20);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await assertCentered();
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const island = page.getByRole('img', { name: 'Lowlands island' });
  const raster = () => island.evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.width, height: canvas.height, style: canvas.style.cssText,
  }));
  const pivotPosition = () => center.evaluate((dot: SVGCircleElement) => ({ x: dot.cx.baseVal.value, y: dot.cy.baseVal.value }));
  const rasterBefore = await raster();
  const pivotBefore = await pivotPosition();
  await page.clock.install();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  for (const [direction, endView] of [['right', '2'], ['left', '1']] as const) {
    await page.getByRole('button', { name: `Rotate island ${direction}` }).click();
    await page.clock.fastForward(32);
    for (let step = 0; step < 3; step++) {
      await page.clock.fastForward(120);
      await expect(island).toHaveAttribute('data-turning', 'true');
      const { left, right, top, bottom } = await outlineMargins();
      expect(Math.min(left, right, top, bottom)).toBeGreaterThan(20);
      if (step === 1) expect(Math.max(Math.abs(left - right), Math.abs(top - bottom))).toBeGreaterThan(10);
      expect(await raster()).toEqual(rasterBefore);
      expect(await pivotPosition()).toEqual(pivotBefore);
    }
    await page.clock.fastForward(160);
    await expect(island).toHaveAttribute('data-view', endView);
    await expect(island).toHaveAttribute('data-turning', 'false');
    await assertCentered(20);
    expect(await raster()).toEqual(rasterBefore);
    expect(await pivotPosition()).toEqual(pivotBefore);
  }
  await page.clock.resume();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await bounds.boundingBox())!.width).toBeLessThan(1000);
  await assertCentered(20);
  await page.getByRole('group', { name: 'Fog view' }).getByRole('button', { name: 'Off' }).click();
  await assertCentered(20);
  await page.getByRole('combobox', { name: 'Projection' }).selectOption('orthographic');
  await assertCentered(20);
  await zoomOffset.fill('15');
  await rotation.uncheck();
  await expect(center).toBeHidden();
  await expect(bounds).toBeVisible();
  await page.reload();
  await expect(bounds).toBeVisible();
  await expect(center).toBeHidden();
  await page.getByText('Camera lens', { exact: true }).click();
  await expect(control).toBeChecked();
  await expect(zoomOffset).toHaveValue('15');
  await control.uncheck();
  await expect(bounds).toBeHidden();
});

test('Camera keeps the same framing with the guide hidden across viewport sizes', async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 997 });
  await page.goto('./studies/camera/index.html#/camera?seed=732674&view=1&viewportGuide=1&cloudMotion=still&waveMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByText('Camera lens', { exact: true }).click();
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const guide = page.getByRole('checkbox', { name: 'Show rotation guide' });
  const outline = page.locator('.camera-rotation-outline polygon');
  const bounds = page.locator('.camera-viewport-outline');
  const zoom = page.getByRole('slider', { name: 'Zoom offset' });
  const framing = () => scene.evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.width, height: canvas.height, style: canvas.style.cssText, pixels: canvas.toDataURL(),
  }));
  const assertTogglingKeepsFraming = async (minimumInset?: number) => {
    await expect(guide).not.toBeChecked();
    const before = await framing();
    await guide.check();
    await expect(outline).toBeVisible();
    expect(await framing()).toEqual(before);
    const rect = (await bounds.boundingBox())!, square = (await outline.boundingBox())!;
    const margins = [square.x - rect.x, rect.x + rect.width - square.x - square.width,
      square.y - rect.y, rect.y + rect.height - square.y - square.height];
    expect(Math.abs(margins[0] - margins[1])).toBeLessThan(3);
    expect(Math.abs(margins[2] - margins[3])).toBeLessThan(3);
    if (minimumInset !== undefined) expect(Math.min(...margins)).toBeGreaterThan(minimumInset);
    await guide.uncheck();
    await expect(outline).toBeHidden();
    expect(await framing()).toEqual(before);
  };
  await expect(zoom).toHaveValue('20');
  await assertTogglingKeepsFraming();
  await zoom.fill('0');
  await assertTogglingKeepsFraming(20);

  for (const viewport of [{ width: 1280, height: 800 }, { width: 430, height: 820 }, { width: 1728, height: 997 }]) {
    const previousSize = await bounds.textContent();
    await zoom.fill('20');
    await page.setViewportSize(viewport);
    await expect(bounds).not.toHaveText(previousSize!);
    await assertTogglingKeepsFraming();
    await zoom.fill('0');
    await assertTogglingKeepsFraming(20);
  }

  await guide.check();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const viewport = scene.locator('..');
  const beforePan = await framing();
  await viewport.press('d');
  await expect(scene).not.toHaveAttribute('data-pan-x', '0');
  const panned = await framing();
  expect(panned.style).not.toBe(beforePan.style);
  await guide.uncheck();
  expect(await framing()).toEqual(panned);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await assertTogglingKeepsFraming(20);
});

test('Camera timeline supports dragging and keyboard timing edits in both phases', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./studies/camera/index.html#/camera?seed=902479');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const section = page.getByText('Camera motion', { exact: true });
  await section.click();
  const before = page.getByRole('group', { name: 'Before swap' });
  const after = page.getByRole('group', { name: 'After swap' });
  const zoomOut = before.getByRole('slider', { name: 'Zoom out start' });
  const fogIn = before.getByRole('slider', { name: 'Fog in start' });
  const zoomIn = after.getByRole('slider', { name: 'Zoom in start' });
  const fogOut = after.getByRole('slider', { name: 'Fog out start' });
  await expect(zoomOut).toHaveAttribute('aria-valuetext', '0 s start, 1 s duration');
  await expect(fogIn).toHaveAttribute('aria-valuetext', '0.2 s start, 1 s duration');
  await expect(zoomIn).toHaveAttribute('aria-valuetext', '0 s start, 2.4 s duration');
  await expect(fogOut).toHaveAttribute('aria-valuetext', '0 s start, 1.5 s duration');
  await fogIn.scrollIntoViewIfNeeded();
  const drag = await fogIn.evaluate(bar => {
    const { x, y, width, height } = bar.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2, dx: bar.parentElement!.getBoundingClientRect().width / 10 };
  });
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x + drag.dx, drag.y, { steps: 4 });
  await page.mouse.up();
  await expect(fogIn).toHaveAttribute('aria-valuetext', '0.5 s start, 1 s duration');
  await zoomOut.press('ArrowRight');
  await zoomIn.press('PageUp');
  await fogOut.press('ArrowRight');
  await page.reload();
  await section.click();
  await expect(zoomOut).toHaveAttribute('aria-valuenow', '0.05');
  await expect(fogIn).toHaveAttribute('aria-valuenow', '0.5');
  await expect(zoomIn).toHaveAttribute('aria-valuenow', '0.25');
  await expect(fogOut).toHaveAttribute('aria-valuenow', '0.05');
  await page.getByRole('button', { name: 'Reset clip positions' }).click();
  await expect(fogIn).toHaveAttribute('aria-valuenow', '0.2');
  await expect(zoomIn).toHaveAttribute('aria-valuenow', '0');
  await expect(page).not.toHaveURL(/(?:zoomOutAt|fogInAt|zoomInAt|fogOutAt)=/);
});

test('Camera Generate uses the loader with reduced motion or non-Custom fog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const workerRequests: string[] = [];
  page.on('request', request => {
    if (/\/camera-island\.worker-[^/]+\.js$/.test(request.url())) workerRequests.push(request.url());
  });
  for (const [seed, fog, reducedMotion] of [[42, '', 'reduce'], [43, '&seaFog=off', 'no-preference']] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(`./studies/camera/index.html#/camera?seed=902479${fog}`);
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    const scene = page.getByRole('img', { name: 'Lowlands island' });
    const field = page.getByRole('textbox', { name: 'Seed' });
    if (fog) await expect(scene).toHaveAttribute('data-sea-fog-pass', '0');
    await field.fill(String(seed));
    await page.getByRole('button', { name: 'Generate from seed' }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]seed=${seed}(?:&|$)`));
    await expect(scene).not.toHaveAttribute('data-fog-transition', /.+/);
    await expect(page.getByRole('alert')).toBeHidden();
  }
  expect(workerRequests).toEqual([]);
});

test('Camera Random plays the fog transition without editing the seed at mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./studies/camera/index.html#/camera?seed=902479');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const random = page.getByRole('button', { name: 'Generate random island' });
  const uploads = Number(await scene.getAttribute('data-source-uploads'));
  await expect(random).toHaveText('Random');
  await random.click();
  await expect(scene).toHaveAttribute('data-fog-transition', 'covering');
  await expect(scene).toHaveAttribute('data-fog-transition', 'revealing');
  await expect(scene).toHaveAttribute('data-source-uploads', String(uploads + 1));
  await expect(random).toBeEnabled();
  await expect(scene).not.toHaveAttribute('data-fog-transition', /.+/);
  await expect(page.getByRole('textbox', { name: 'Seed' })).not.toHaveValue('902479');
  await expect(page.getByRole('slider', { name: 'Haze strength' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset fog' })).toBeVisible();
  await page.getByText('Low mist shape', { exact: true }).press('Enter');
  const mist = page.getByRole('group', { name: 'Low mist shape' }).getByRole('slider', { name: 'Spread' });
  await mist.press('ArrowRight');
  await expect(mist).toBeFocused();
  await expect(mist).toHaveValue('94');
  const bank = page.getByRole('group', { name: 'Low mist shape' }).getByRole('slider', { name: 'Bank shape' });
  await bank.press('End');
  await expect(bank).toBeFocused();
  await expect(bank).toHaveAttribute('aria-valuetext', 'Wisps 100%');
  await expect(page.locator('[data-arrival]')).toHaveCount(0);
  await expect(page.locator('.study-view-dock').getByRole('button', { name: /fit/i })).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Camera Clear-water reach draws fog into the center without raising Fog cover', async ({ page }) => {
  await page.goto('./studies/camera/index.html#/camera?seed=902479&coastView=plan&cloudMotion=still&waveMotion=still&seaFogReach=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const reach = page.getByRole('slider', { name: 'Clear-water reach' });
  const cover = page.getByRole('slider', { name: 'Fog cover' });
  const centerLightness = () => scene.evaluate(async (canvas: HTMLCanvasElement) => {
    const image = new Image();
    image.src = canvas.toDataURL();
    await image.decode();
    const rect = canvas.getBoundingClientRect();
    const frame = canvas.parentElement!.getBoundingClientRect();
    const sx = image.width / rect.width, sy = image.height / rect.height;
    const sample = document.createElement('canvas');
    sample.width = sample.height = 1;
    const context = sample.getContext('2d')!;
    context.drawImage(image, (frame.left - rect.left + frame.width * 0.45) * sx,
      (frame.top - rect.top + frame.height * 0.45) * sy, frame.width * 0.10 * sx, frame.height * 0.10 * sy, 0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return (r + g + b) / 3;
  });
  await expect(reach).toHaveValue('0');
  const baseline = await centerLightness();
  const uploads = await scene.getAttribute('data-source-uploads');
  await reach.press('Home');
  await expect(reach).toHaveValue('-300');
  await expect(page).toHaveURL(/seaFogReach=-300/);
  await expect(cover).toHaveValue('0');
  await expect.poll(centerLightness).toBeGreaterThan(baseline + 3);
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await page.reload();
  await expect(reach).toHaveValue('-300');
  await expect.poll(centerLightness).toBeGreaterThan(baseline + 3);
});

test('Camera Fog cover closes the clear opening over both land and water', async ({ page }) => {
  await page.goto('./studies/camera/index.html#/camera?seed=902479');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const cover = page.getByRole('slider', { name: 'Fog cover' });
  const uploads = await scene.getAttribute('data-source-uploads');
  const coloredSamples = () => scene.evaluate(async (canvas: HTMLCanvasElement) => {
    const image = new Image();
    image.src = canvas.toDataURL();
    await image.decode();
    const sample = document.createElement('canvas');
    sample.width = sample.height = 32;
    const context = sample.getContext('2d')!;
    context.drawImage(image, 0, 0, sample.width, sample.height);
    const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
    let distinct = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 25) distinct++;
    }
    return distinct;
  });
  await expect(cover).toHaveValue('0');
  await expect.poll(coloredSamples).toBeGreaterThan(100);
  await cover.press('End');
  await expect(page).toHaveURL(/seaFogCover=100/);
  await expect.poll(coloredSamples).toBe(0);
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  await expect(page.getByRole('slider', { name: 'Clear-water reach' })).toHaveValue('90');
  await cover.press('Home');
  await expect(page).not.toHaveURL(/seaFogCover=/);
  await expect.poll(coloredSamples).toBeGreaterThan(100);

  await page.goto('./studies/camera/index.html#/camera?seed=902484&coastView=plan&seaFogCover=100');
  await expect(cover).toHaveValue('100');
  await expect(scene).toHaveAttribute('data-projection', 'plan');
  await expect.poll(coloredSamples).toBe(0);
  await expect(page.getByRole('alert')).toBeHidden();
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
