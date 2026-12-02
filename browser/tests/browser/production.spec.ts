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

test('Base Shapes resets to opening settings without resetting the camera or comparison', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/terrain/index.html#/base?seed=902479&coastRelief=1&waterPlaneOpacity=42&waterPlaneColor=%23123456&seaFog=off&waveMotion=still&cloudMotion=still&waves=1');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  const reset = panel.getByRole('button', { name: 'Reset settings' });
  const params = () => new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  const opening = params();
  await expect(page.getByText('Proposed', { exact: true })).toHaveCount(0);
  const split = page.getByRole('button', { name: 'Split view', exact: true });
  await split.click();
  await expect(page.getByText('Current', { exact: true })).toBeVisible();
  await expect(page.getByText('Proposed', { exact: true })).toHaveCount(0);
  const comparison = page.locator('.base-coast-comparison.is-split');
  await expect(comparison.locator('canvas:visible')).toHaveCount(2);
  const scene = comparison.locator('canvas[data-coast="proposed"]');
  const snapshot = () => page.evaluate(() => (window as Window & { __pilot: { snapshot(): unknown } }).__pilot.snapshot());
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const before = await snapshot();
  const beforeImage = await scene.screenshot({ scale: 'css' });
  const open = async (label: string) => panel.locator('summary').getByText(label, { exact: true }).click();
  const relief = panel.getByRole('slider', { name: 'Relief height', exact: true });
  const opacity = panel.getByRole('slider', { name: 'Opacity (%)', exact: true });
  const tint = panel.locator('label').filter({ hasText: 'Deep water color' }).locator('input');
  const waves = panel.getByRole('checkbox', { name: 'Show waves', exact: true });
  const sun = panel.getByRole('checkbox', { name: 'Sun lighting', exact: true });
  await open('Base relief');
  await relief.fill('3');
  await open('Water');
  await opacity.fill('65');
  await tint.fill('#bada55');
  await open('Waves');
  await waves.uncheck();
  await sun.uncheck();
  await expect.poll(() => params().get('coastRelief')).toBe('3');
  expect((await scene.screenshot({ scale: 'css' })).equals(beforeImage)).toBe(false);
  await reset.focus();
  await reset.press('Enter');
  await expect(reset).toBeFocused();
  await expect(relief).toHaveValue('1');
  await expect(relief).toHaveAttribute('aria-valuetext', '1 world unit');
  await expect(opacity).toHaveValue('42');
  await expect(tint).toHaveValue('#123456');
  await expect(waves).toBeChecked();
  await expect(sun).toBeChecked();
  opening.set('coastSplit', '1');
  expect([...params().entries()].sort()).toEqual([...opening.entries()].sort());
  expect(await snapshot()).toEqual(before);
  expect((await scene.screenshot({ scale: 'css' })).equals(beforeImage)).toBe(true);
  await opacity.fill('65');
  expect(params().get('waterPlaneColor')).toBe('#123456');
  await page.setViewportSize({ width: 390, height: 844 });
  await reset.click();
  await expect(reset).toBeInViewport();
  await expect(opacity).toHaveValue('42');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Base Shapes contours are opt-in vector guides over the existing flat coast', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const route = './studies/terrain/index.html#/base?seed=902479&waveMotion=still&cloudMotion=still';
  await page.goto(`${route}&coastRelief=8&beachGradeWidth=2`);
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await panel.getByText('Base relief', { exact: true }).click();
  const mode = panel.getByRole('combobox', { name: 'Relief mode' });
  const guides = panel.getByRole('checkbox', { name: 'Show contours' });
  const relief = panel.getByRole('slider', { name: 'Relief height', exact: true });
  // The scene canvas bleeds behind the sidebar; compare only the unobstructed scene.
  const screenshot = () => page.screenshot({ scale: 'css', clip: { x: 24, y: 170, width: 820, height: 515 } });
  const original = await screenshot();
  const uploads = await scene.getAttribute('data-source-uploads');
  await expect(mode).toHaveValue('original');
  await expect(guides).toBeDisabled();
  await mode.selectOption('contours');
  await expect(guides).toBeChecked();
  await expect(relief).toBeDisabled();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  expect(Number(await scene.getAttribute('data-shape-shore-loops'))).toBeGreaterThan(1);
  await expect(scene).toHaveAttribute('data-shape-beach-loops', '5');
  const withGuides = await screenshot();
  await guides.focus();
  await guides.press('Space');
  await expect(guides).toBeFocused();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '0');
  await expect(scene).toHaveAttribute('data-shape-beach-loops', '0');
  const flat = await screenshot();
  expect(withGuides.equals(flat)).toBe(false);
  expect(original.equals(flat)).toBe(false);
  await expect(scene).toHaveAttribute('data-source-uploads', uploads!);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('coastRelief')).toBe('8');
  await mode.selectOption('original');
  await expect(relief).toHaveValue('8');
  await expect(relief).toBeEnabled();
  expect((await screenshot()).equals(original)).toBe(true);

  await page.goto(`${route}&reliefMode=contours&showContours=0`);
  await page.reload();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '0');
  expect((await screenshot()).equals(flat)).toBe(true);
  await panel.getByText('Base relief', { exact: true }).click();
  await expect(mode).toHaveValue('contours');
  await expect(guides).not.toBeChecked();
  await guides.check();
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(scene).toHaveAttribute('data-projection', 'plan');
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  const beachHighlight = panel.getByRole('checkbox', { name: 'Highlight beaches' });
  await beachHighlight.uncheck();
  await expect(scene).toHaveAttribute('data-shape-beach-loops', '5');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Base Shapes contours separate the northern guide without crossing beaches or water', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/terrain/index.html#/base?seed=15507&reliefMode=contours&coastView=plan&waveMotion=still&cloudMotion=still');
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  const capture = async () => (await page.screenshot({
    scale: 'css', clip: { x: 24, y: 120, width: 810, height: 615 },
  })).toString('base64');
  const withGuides = await capture();
  await page.getByText('Base relief', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Show contours' }).uncheck();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '0');
  const result = await page.evaluate(async images => {
    const [{ pixels: guides, width }, { pixels: land }] = await Promise.all(images.map(async source => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return { pixels: context.getImageData(0, 0, image.width, image.height).data, width: image.width };
    }));
    const gold = new Set<number>();
    let overSand = 0, overWater = 0;
    for (let i = 0; i < guides.length; i += 4) {
      if (guides[i] < 245 || guides[i + 1] < 180 || guides[i + 1] > 214 || guides[i + 2] >= 100) continue;
      gold.add(i / 4);
      // Sand is warm-toned, unlike the green land and blue water on this seed.
      if (land[i] > land[i + 1] + 5 && land[i + 1] > land[i + 2] + 5) overSand++;
      if (land[i + 2] > land[i]) overWater++;
    }
    const strokes: { size: number; top: number; bottom: number }[] = [];
    for (const start of gold) {
      const stroke = [start];
      gold.delete(start);
      let top = Math.floor(start / width), bottom = top;
      for (let head = 0; head < stroke.length; head++) {
        const x = stroke[head] % width, y = Math.floor(stroke[head] / width);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        // Allow subpixel raster gaps without bridging the visible neck.
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          const next = (y + dy) * width + x + dx;
          if (gold.delete(next)) stroke.push(next);
        }
      }
      if (stroke.length > 30) strokes.push({ size: stroke.length, top, bottom });
    }
    return { strokes: strokes.sort((a, b) => a.top - b.top), overSand, overWater };
  }, [withGuides, await capture()]);
  expect(result.strokes).toHaveLength(2);
  expect(result.strokes[0].bottom).toBeLessThan(result.strokes[1].top);
  expect(result.strokes[0].size).toBeLessThan(result.strokes[1].size);
  expect(result.overSand).toBe(0);
  expect(result.overWater).toBe(0);
});

test('Base Shapes contours follow the generated seed and keep both winding-channel banks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const route = './studies/terrain/index.html#/base?reliefMode=contours&waveMotion=still&cloudMotion=still';
  const scene = page.locator('canvas[data-coast="proposed"]:visible');
  await page.goto(`${route}&seed=77`);
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '1');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await panel.getByRole('textbox', { name: 'Seed', exact: true }).fill('114949');
  await panel.getByRole('button', { name: 'Generate from seed', exact: true }).click();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '3');
  const windingChannel = panel.getByRole('checkbox', { name: 'Winding channel' });
  await windingChannel.uncheck();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  await windingChannel.check();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '3');

  await page.goto(`${route}&seed=114949&studyView=grid&studySeeds=114949%2C902480%2C902481%2C902482`);
  await expect(scene).toHaveCount(4);
  for (const [i, loops] of ['3', '2', '1', '2'].entries()) {
    await expect(scene.nth(i)).toHaveAttribute('data-shape-inland-loops', loops);
  }
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Base Shapes ranks fit the mainland and render as a separate flat overlay', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const route = './studies/terrain/index.html#/base?reliefMode=contours&waveMotion=still&cloudMotion=still';
  await page.goto(`${route}&seed=760784&coastView=plan`);
  const scene = page.locator('canvas[data-coast="proposed"]:visible');
  const snapshot = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const points = () => scene.evaluate((canvas: HTMLCanvasElement) => JSON.parse(canvas.dataset.highPoints ?? '[]'));
  await expect(scene).toHaveAttribute('data-high-points', '[]');
  await page.getByText('Base relief', { exact: true }).click();
  const high = page.getByRole('checkbox', { name: 'Show high points' });
  const contours = page.getByRole('checkbox', { name: 'Show contours' });
  await contours.uncheck();
  const flat = await snapshot();
  await high.focus();
  await high.press('Space');
  await expect(high).toBeChecked();
  await expect(high).toBeFocused();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '0');
  expect(await points()).toEqual([expect.objectContaining({ label: 'H1' })]);
  await expect(page.getByText('H1', { exact: true })).toBeVisible();
  await expect(page.getByText('H2', { exact: true })).toHaveCount(0);
  expect(await snapshot()).not.toBe(flat);
  await high.uncheck();
  await expect(scene).toHaveAttribute('data-high-points', '[]');
  await expect(page.getByText('H1', { exact: true })).not.toBeVisible();
  expect(await snapshot()).toBe(flat);

  await page.goto(`${route}&seed=314159&showHighPoints=1`);
  await expect(page.getByText('H2', { exact: true })).toBeVisible();
  expect(await points()).toEqual(['H1', 'H2'].map(label => expect.objectContaining({ label })));

  await page.goto(`${route}&seed=129547&showHighPoints=1`);
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  await expect(scene).toHaveAttribute('data-shape-cliff-banks', '2');
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', /^(?:[2-9]|[1-9]\d+)$/);
  const marks = await points();
  expect(marks).toEqual(['H1', 'H2', 'H3'].map(label => expect.objectContaining({ label })));
  const shoulder = page.getByText('H3', { exact: true });
  await expect(shoulder).toBeVisible();
  const oblique = await shoulder.boundingBox();
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(scene).toHaveAttribute('data-projection', 'plan');
  await expect(shoulder).toBeVisible();
  expect(await shoulder.boundingBox()).not.toEqual(oblique);
  expect(await points()).toEqual(marks);
  await page.reload();
  await expect(scene).toHaveAttribute('data-shape-inland-loops', '2');
  expect(await points()).toEqual(marks);
  await page.getByText('Base relief', { exact: true }).click();
  const cliffCount = await scene.getAttribute('data-shape-cliff-runs');
  await high.uncheck();
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', cliffCount!);
  await high.check();
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', cliffCount!);
  await page.getByRole('combobox', { name: 'Relief mode' }).selectOption('original');
  await expect(high).toBeDisabled();
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', '0');
  await expect(scene).toHaveAttribute('data-high-points', '[]');
  await expect(shoulder).not.toBeVisible();
});

test('Base Shapes draws adjustable equal-elevation contours without changing terrain', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/terrain/index.html#/base?seed=129547&reliefMode=contours&coastView=plan&topography=1&waveMotion=still&cloudMotion=still');
  const scene = page.locator('canvas[data-coast="proposed"]:visible');
  await expect(scene).toHaveAttribute('data-elevation-levels', /^\[5,10,15,/);
  await expect(scene).toHaveAttribute('data-relief-triangles', '0');
  const cliffCount = await scene.getAttribute('data-shape-cliff-runs');
  await page.getByText('Base relief', { exact: true }).click();
  const interval = page.getByRole('slider', { name: 'Contour interval' });
  await interval.fill('8');
  await expect(page).toHaveURL(/[?&]topoInterval=8(?:&|$)/);
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40]');
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', cliffCount!);
  await page.getByRole('slider', { name: 'Map relief height', exact: true }).fill('60');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40,48,56]');
  const image = await scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await page.getByRole('slider', { name: 'Slope run' }).fill('34');
  await expect(page).toHaveURL(/[?&]topoSlope=34(?:&|$)/);
  expect(await scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(image);
  await page.getByRole('checkbox', { name: 'Show contours', exact: true }).uncheck();
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', '0');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40,48,56]');
  await page.reload();
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40,48,56]');
  await page.getByText('Base relief', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Relief mode' }).selectOption('original');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[]');
  await expect(interval).toBeHidden();
});

test('Base Shapes elevation raises the contour surface without changing the guide layout', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/terrain/index.html#/base?seed=129547&reliefMode=elevation&topography=1&waveMotion=still&cloudMotion=still');
  const scene = page.locator('canvas[data-coast="proposed"]:visible');
  await expect(scene).toHaveAttribute('data-elevation-surface', 'raised');
  await expect(scene).toHaveAttribute('data-projection', 'oblique');
  await page.getByText('Base relief', { exact: true }).click();
  const mode = page.getByRole('combobox', { name: 'Relief mode' });
  const noise = page.getByRole('checkbox', { name: 'Vary slopes' });
  const contours = page.getByRole('checkbox', { name: 'Show elevation contours' });
  await expect(noise).not.toBeChecked();
  await expect(contours).toBeDisabled();
  const readImage = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const baseImage = await readImage();
  await noise.check();
  await expect(page).toHaveURL(/[?&]varySlopes=1(?:&|$)/);
  expect(await readImage()).not.toBe(baseImage);
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(contours).toBeEnabled();
  await expect(scene).toHaveAttribute('data-elevation-levels', /^\[5,10,15,/);
  const bake = await scene.getAttribute('data-elevation-bakes');
  await page.getByRole('slider', { name: 'Contour interval' }).fill('8');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40]');
  await expect(scene).toHaveAttribute('data-elevation-bakes', bake!);
  await page.getByRole('slider', { name: 'Map relief height' }).fill('60');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40,48,56]');
  await expect(scene).not.toHaveAttribute('data-elevation-bakes', bake!);
  const cliffRuns = await scene.getAttribute('data-shape-cliff-runs');
  const shores = await scene.getAttribute('data-shape-shore-loops');
  await mode.selectOption('contours');
  await expect(scene).toHaveAttribute('data-elevation-surface', 'off');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40,48,56]');
  await expect(scene).toHaveAttribute('data-shape-cliff-runs', cliffRuns!);
  await expect(scene).toHaveAttribute('data-shape-shore-loops', shores!);
  await mode.selectOption('elevation');
  const height = page.getByRole('slider', { name: 'Map relief height' });
  await expect(height).toHaveAttribute('min', '0');
  await height.press('Home');
  await expect(height).toHaveValue('0');
  await expect(page).toHaveURL(/[?&]topoHeight=0(?:&|$)/);
  await expect(scene).toHaveAttribute('data-elevation-levels', '[]');
  await expect(scene).toHaveAttribute('data-shape-shore-loops', shores!);
  await mode.selectOption('original');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[]');
  await expect(noise).toBeHidden();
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
