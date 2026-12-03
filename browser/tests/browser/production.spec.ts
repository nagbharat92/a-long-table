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
  await expect(page.locator('.p-home-directory h2')).toHaveText(['V5', 'V4', 'V3', 'V2', 'V1', 'Shared']);
  await expect(page.locator('.p-home-card')).toHaveCount(23);
  await expect(page.locator('.p-home-card img')).toHaveCount(21);
  await expect(page.locator('.p-home-card img').first()).toBeVisible();
  await expect(page.locator('aside[data-parallel-preview]')).toHaveCount(0);
  expect(await page.evaluate(() => Object.hasOwn(window, '__longTable'))).toBe(false);
  await page.getByRole('link', { name: 'Art Lab', exact: true }).click();
  await expect(page).toHaveURL(/\/a-long-table\/#\/art-lab$/);
  await expect(page.getByRole('img', { name: 'Villager idle preview' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Villager on a grass tile' })).toBeVisible();
  await page.goto('./#/world-art-lab');
  await expect(page.getByRole('heading', { name: 'World Art Lab', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Grass 01', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Grass 09', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Grass 09', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Characters', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Villager', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Grass 09', exact: true })).toBeVisible();
  for (const mode of ['geometry-lab', 'surface-lab', 'gameplay-tiles', 'gameplay', 'play', 'island', 'character', 'character-lab', 'foliage', 'navigation', 'ui']) {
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
  ['Base Shapes V4', 'base-shapes-v4', '#/base-shapes-v4', 'base-shapes-v4'],
  ['Base Shapes V3', 'sculpting', '', ''],
  ['Wrapping Banks', 'wrapping-banks', '', 'wrapping-banks'],
  ['Base Shapes and Water', 'terrain', '#/base', 'base'],
  ['Contours', 'contours', '#/contours', 'contours'],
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

test('Base Shapes V4 opens with the shared scene and a single Oblique view', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/base-shapes-v4/index.html#/base-shapes-v4?studyView=grid&coastSplit=1');
  await expect(page).toHaveTitle('Base Shapes V4');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  await expect(scene).toBeVisible();
  await expect(page.locator('canvas:visible')).toHaveCount(1);
  await expect(scene).toHaveAttribute('data-projection', 'oblique');
  await expect(scene).toHaveAttribute('data-lens', 'perspective');
  await expect(scene).toHaveAttribute('data-cliff-mode', 'volume');
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'contact');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  const snapshot = () => page.evaluate(() => window.__pilot?.snapshot());
  expect(await snapshot()).toMatchObject({
    seed: 902479, studyView: 'single',
    sun: { azimuth: 50, elevation: 70 }, aoStrength: 100,
    environment: { showSeabed: true, water: { plane: true, shadows: true }, seaFog: { mode: 'custom' } },
  });
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  await expect(panel.getByRole('heading', { name: 'Base Shapes V4' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Generate random island' })).toBeVisible();
  await expect(panel.locator('details')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Island layout' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Split view' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(scene).toHaveAttribute('data-view', '1');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(async () => Number(await scene.getAttribute('data-zoom'))).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(scene).toHaveAttribute('data-zoom', '1');
  const seed = panel.getByRole('textbox', { name: 'Seed', exact: true });
  await seed.fill('902484');
  await expect(panel.getByRole('button', { name: 'Generate from seed' })).toBeEnabled();
  await seed.press('Enter');
  await expect.poll(snapshot).toMatchObject({ seed: 902484, generationCount: 2 });
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Base Shapes V4 applies, bypasses, and restores each terrain node without losing edits', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => { document.body.dataset.copiedSetup = text; },
    });
  });
  await page.goto('./studies/base-shapes-v4/index.html#/base-shapes-v4?seed=902479&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands island' });
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  const editor = page.getByRole('region', { name: 'Terrain node editor' });
  const open = page.getByRole('button', { name: 'Open node editor' });
  const snapshot = () => page.evaluate(() => window.__pilot?.snapshot());
  const scenePixels = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const opening = await scenePixels();
  await open.click();

  const stages = [
    ['island', 'Island', { land: false }],
    ['coastline', 'Coastline', { settings: { variation: 0 } }],
    ['coastal-breakup', 'Coastal Breakup', { settings: { channel: 0 } }],
    ['base-relief', 'Base Relief', { settings: { relief: 0, mesh: 0 } }],
    ['cliff-shape', 'Cliff Shape', { settings: { taper: 0, ledge: 0 } }],
    ['beach-shape', 'Beach Shape', { beaches: false, settings: { beachWidth: 0 } }],
    ['seabed', 'Seabed', { seabed: false }],
    ['terrain-output', 'Terrain Output', { land: false }],
  ] as const;
  await expect(editor.locator('article')).toHaveCount(stages.length);
  for (const [index, [id, title, bypass]] of stages.entries()) {
    const card = editor.locator(`article[data-node-id="${id}"]`);
    await expect(card.getByRole('img', { name: `${title} preview`, exact: true })).toBeVisible();
    if (index > 0) await expect(editor.locator(`path[data-from="${stages[index - 1][0]}"][data-to="${id}"]`)).toHaveCount(1);
    const eye = card.getByRole('button', { name: `Enable ${title}`, exact: true });
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await eye.press('Enter');
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(snapshot).toMatchObject({ terrainGraph: bypass });
    await expect.poll(scenePixels).not.toBe(opening);
    await eye.press('Space');
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(scenePixels).toBe(opening);
  }

  const inspector = panel.locator('.contours-node-inspector');
  await editor.getByRole('button', { name: 'Base Relief', exact: true }).press('Enter');
  const relief = inspector.getByRole('slider', { name: 'Relief height' });
  await expect(relief).toHaveAccessibleDescription(/raises or lowers/i);
  await relief.fill('4');
  await expect.poll(snapshot).toMatchObject({ terrainGraph: { settings: { relief: 4 } } });
  await editor.getByRole('button', { name: 'Beach Shape', exact: true }).press('Enter');
  await inspector.getByRole('slider', { name: 'Beach grade width' }).fill('6');
  await expect.poll(snapshot).toMatchObject({ terrainGraph: { settings: { beachWidth: 6 } } });
  const beach = editor.locator('article[data-node-id="beach-shape"]');
  await beach.getByRole('button', { name: 'Enable Beach Shape', exact: true }).press('Enter');
  await expect(inspector.getByRole('slider', { name: 'Beach grade width' })).toHaveValue('6');
  await panel.getByRole('button', { name: 'Copy setup' }).click();
  const copied = JSON.parse((await page.locator('body').getAttribute('data-copied-setup'))!);
  expect(copied).toMatchObject({ schema: 'base-shapes-v4/setup@1' });
  expect(copied.nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'base-relief', enabled: true, parameters: expect.objectContaining({ coastRelief: 4 }) }),
    expect.objectContaining({ id: 'beach-shape', enabled: false, parameters: { beachGradeWidth: 6 } }),
  ]));
  expect(copied.connections).toHaveLength(stages.length - 1);
  await page.goto(copied.url);
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect.poll(snapshot).toMatchObject({ terrainGraph: { beaches: false, settings: { relief: 4, beachWidth: 0 } } });
  await open.click();
  await editor.getByRole('button', { name: 'Island', exact: true }).press('Enter');
  const seed = inspector.getByRole('spinbutton', { name: 'Island seed', exact: true });
  await seed.fill('902484');
  await seed.press('Enter');
  await expect.poll(snapshot).toMatchObject({ seed: 902484, generationCount: 2 });
  await page.getByRole('button', { name: 'Close node editor' }).click();
  await expect(inspector).toBeHidden();
  await expect(panel.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('902484');
});

test('Base Shapes V4 resets terrain without moving the camera or hiding its toolbar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/base-shapes-v4/index.html#/base-shapes-v4?seed=902484&coastRelief=4&beachGradeWidth=6&terrainBypass=base-relief&terrainNodeLayout=18,0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  const dock = page.locator('.v4-view-dock');
  const editor = page.getByRole('region', { name: 'Terrain node editor' });
  await expect(panel.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  await expect(panel.getByText('a long table', { exact: true })).toHaveCount(0);
  await expect(dock.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('href', '../../#/');
  await expect(dock.getByText('a long table', { exact: true })).toBeVisible();
  await dock.getByRole('button', { name: 'Open node editor' }).click();
  await expect(editor.locator('.contours-editor-hint')).toHaveCount(0);
  await expect(editor.getByRole('button', { name: /^Reset / })).toHaveCount(8);
  await expect(dock.getByRole('button', { name: 'Fit graph' })).toBeVisible();
  await expect(dock.getByRole('button', { name: 'Close node editor' })).toBeVisible();
  await dock.getByRole('button', { name: 'Rotate island right' }).click();
  await dock.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const snapshot = () => page.evaluate(() => window.__pilot?.snapshot() as { camera: { zoom: number }; view: number });
  await expect.poll(snapshot).toMatchObject({ view: 1 });
  await expect.poll(async () => (await snapshot()).camera.zoom).toBeGreaterThan(1);
  const camera = (await snapshot()).camera;
  await editor.getByRole('button', { name: 'Base Relief', exact: true }).press('Enter');
  await editor.getByRole('button', { name: 'Reset Base Relief', exact: true }).press('Enter');
  await expect(editor.getByRole('button', { name: 'Enable Base Relief' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('slider', { name: 'Relief height' })).toHaveValue('8');
  await expect.poll(snapshot).toMatchObject({ seed: 902484, camera, terrainGraph: { settings: { relief: 8, beachWidth: 6 } } });
  const copy = panel.getByRole('button', { name: 'Copy setup' });
  const reset = panel.getByRole('button', { name: 'Reset all' });
  await expect(copy).toBeVisible();
  await expect(reset).toBeVisible();
  expect((await copy.boundingBox())!.y).toBe((await reset.boundingBox())!.y);
  await reset.click();
  await expect.poll(snapshot).toMatchObject({ seed: 902479, view: 1, camera, terrainGraph: { settings: { relief: 8, beachWidth: 0 } } });
  await expect(page).toHaveURL(/terrainNodeLayout=18%2C0/);
  await dock.getByRole('button', { name: 'Close node editor' }).click();
  await expect(dock.getByRole('button', { name: 'Open node editor' })).toBeFocused();
});

test('Contours keeps the sidebar focused and reads one height field in both modes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&studyView=grid');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('129547');
  const scene = page.locator('canvas[data-coast="proposed"]:visible');
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute('data-projection', 'oblique');
  await expect(scene).toHaveAttribute('data-cliff-mode', 'volume');
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'contact');
  await expect(scene).toHaveAttribute('data-ao-strength', '1');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(panel.locator('summary')).toHaveText('Height and contours');
  await expect(page.getByRole('button', { name: /Four islands|Split view/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(scene).toHaveAttribute('data-elevation-surface', 'off');
  await expect(scene).toHaveAttribute('data-elevation-profile', 'range');
  await expect(page.getByText('Saddle', { exact: true })).toBeVisible();
  await expect(page.getByText('Valley outlet', { exact: true })).toBeVisible();
  const ridgeGuides = panel.getByRole('checkbox', { name: 'Show ridge guides and labels' });
  await ridgeGuides.uncheck();
  await expect(page.getByText('Saddle', { exact: true })).toHaveCount(0);
  await expect(scene).toHaveAttribute('data-elevation-profile', 'range');
  await panel.getByRole('slider', { name: 'Contour interval' }).fill('8');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40]');
  const shore = await scene.getAttribute('data-shape-shore-loops');
  await panel.getByRole('combobox', { name: 'Relief mode' }).selectOption('elevation');
  await expect(scene).toHaveAttribute('data-elevation-surface', 'raised');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[8,16,24,32,40]');
  await expect(scene).toHaveAttribute('data-shape-shore-loops', shore!);
  const toggle = panel.getByRole('checkbox', { name: 'Show elevation contours' });
  await toggle.uncheck();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await expect(ridgeGuides).not.toBeChecked();
  await expect(scene).toHaveAttribute('data-elevation-levels', '[]');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Contours node editor previews the seed and separates graph navigation from the island camera', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&seed=129547&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const camera = () => page.evaluate(() => (window.__pilot?.snapshot() as { camera: unknown }).camera);
  const open = page.getByRole('button', { name: 'Open node editor' });
  const graph = page.locator('.contours-graph');
  const initialCamera = await camera();
  await open.click();
  await expect(page.getByRole('region', { name: 'Terrain node editor' })).toBeVisible();
  const previewNames = ['Island mask', 'Coast distance', 'Island guides'];
  const previewsFor = (seed: number) => previewNames.map(name =>
    page.getByRole('img', { name: `${name} preview for seed ${seed}`, exact: true }));
  const pixelsFor = async (seed: number) => Promise.all(previewsFor(seed).map(async thumb => {
    await expect(thumb).toBeVisible();
    return thumb.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  }));
  const initialPreviews = await pixelsFor(129547);
  expect(new Set(initialPreviews).size).toBe(3);
  const [, distance, guides] = previewsFor(129547);
  expect(await distance.evaluate((node: HTMLCanvasElement) => {
    const data = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
    const shades = new Set<number>();
    for (let i = 0; i < data.length; i += 4) if (data[i] > 41) shades.add(data[i]);
    return shades.size;
  })).toBeGreaterThan(30);
  const mask = previewsFor(129547)[0];
  await expect(page.locator('canvas[data-coast="proposed"]')).toHaveAttribute('data-guide-field-backend', 'webgl2');
  const fill = () => mask.evaluate((node: HTMLCanvasElement) => {
    const { width, height } = node;
    const { data } = node.getContext('2d')!.getImageData(0, 0, width, height);
    let left = width, right = 0, top = height, bottom = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[4 * (y * width + x)] < 128) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    return Math.max((right - left + 1) / width, (bottom - top + 1) / height);
  });
  expect(await fill()).toBeGreaterThan(0.89);
  expect(await fill()).toBeLessThan(0.93);
  const previewDensity = async () => Promise.all(previewsFor(129547).map(preview =>
    preview.evaluate((node: HTMLCanvasElement) =>
      Math.abs(node.width - node.getBoundingClientRect().width * devicePixelRatio))));
  await expect.poll(async () => Math.max(...await previewDensity())).toBeLessThan(2);
  expect(await mask.evaluate((node: HTMLCanvasElement) => {
    const data = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 18 && data[i] < 239) return true;
    return false;
  })).toBe(true);
  expect(await guides.evaluate((node: HTMLCanvasElement) => {
    const data = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] > data[i + 2] + 30) return true;
    return false;
  })).toBe(true);
  const transform = await graph.evaluate(node => getComputedStyle(node).transform);
  const canvas = page.getByRole('group', { name: 'Node canvas' });
  const nativeWidth = await mask.evaluate((node: HTMLCanvasElement) => node.width);
  await canvas.press('+');
  await expect.poll(() => graph.evaluate(node => getComputedStyle(node).transform)).not.toBe(transform);
  await expect.poll(() => mask.evaluate((node: HTMLCanvasElement) => node.width)).toBeGreaterThan(nativeWidth);
  await expect.poll(async () => Math.max(...await previewDensity())).toBeLessThan(2);
  await page.getByRole('button', { name: 'Fit graph', exact: true }).click();
  await expect.poll(() => mask.evaluate((node: HTMLCanvasElement) => node.width)).toBe(nativeWidth);
  await canvas.press('d');
  expect(await camera()).toEqual(initialCamera);
  await page.getByRole('textbox', { name: 'Seed' }).fill('58535');
  await page.getByRole('button', { name: 'Generate from seed' }).click();
  (await pixelsFor(58535)).forEach((value, i) => expect(value).not.toBe(initialPreviews[i]));
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await expect(graph).toBeHidden();
  const islandCamera = await camera();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(camera).not.toEqual(islandCamera);
  await open.click();
  const oblique = await pixelsFor(58535);
  const tools = page.getByRole('group', { name: 'Node editor tools' });
  const close = tools.getByRole('button', { name: 'Close node editor', exact: true });
  await expect(tools.getByRole('button', { name: 'Fit graph', exact: true }).locator('svg')).toHaveCount(1);
  await expect(close.locator('svg')).toHaveCount(1);
  const frame = (await canvas.boundingBox())!;
  const bar = (await tools.boundingBox())!;
  expect(bar.y - frame.y).toBeCloseTo(14, 0);
  expect(frame.x + frame.width - bar.x - bar.width).toBeCloseTo(16, 0);
  await close.click();
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await open.click();
  const plan = await pixelsFor(58535);
  plan.forEach((value, i) => expect(value).not.toBe(oblique[i]));
  await close.click();
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await open.click();
  (await pixelsFor(58535)).forEach((value, i) => expect(value).not.toBe(plan[i]));
});

test('Contours inspects live node settings and copies the whole setup', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => {
        if (document.body.dataset.clipboardBlocked) throw new DOMException('Denied', 'NotAllowedError');
        document.body.dataset.copiedSetup = text;
      },
    });
  });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&seed=114949&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const header = page.locator('.p-primary-controls');
  const open = header.getByRole('button', { name: 'Open node editor' });
  const copy = header.getByRole('button', { name: 'Copy setup' });
  await expect(header.getByRole('textbox', { name: 'Seed', exact: true })).toBeVisible();
  await expect(copy).toBeVisible();
  await page.getByRole('slider', { name: 'Peak height' }).fill('62');
  await open.click();
  await expect(open).toBeHidden();
  await expect(page.getByRole('button', { name: 'Hide node editor' })).toHaveCount(0);
  const graph = page.getByRole('region', { name: 'Terrain node editor' });
  const inspector = page.locator('.contours-node-inspector');
  const base = graph.getByRole('button', { name: 'Base shape', exact: true });
  await graph.getByRole('img', { name: 'Island mask preview for seed 114949' }).click();
  await expect(base).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector.getByRole('heading', { name: 'Base shape' })).toBeVisible();
  const edge = inspector.getByRole('slider', { name: 'Edge variation' });
  await expect(edge).toHaveAccessibleDescription(/shoreline can wander/i);
  const mask = graph.getByRole('img', { name: 'Island mask preview for seed 114949' });
  const initialMask = await mask.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const variation = await edge.inputValue() === '0' ? '4' : '0';
  await edge.fill(variation);
  await expect.poll(() => mask.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(initialMask);
  const seed = inspector.getByRole('spinbutton', { name: 'Island seed' });
  await seed.fill('129547');
  await seed.press('Enter');
  await expect(graph.getByRole('img', { name: 'Island mask preview for seed 129547' })).toBeVisible();
  await expect(header.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('129547');
  const distance = graph.getByRole('button', { name: 'Distance from coast', exact: true });
  await distance.press('Enter');
  await expect(base).toHaveAttribute('aria-pressed', 'false');
  const beach = inspector.getByRole('slider', { name: 'Beach reach' });
  await expect(beach).toHaveAccessibleDescription(/back of the sand/i);
  const field = graph.getByRole('img', { name: 'Coast distance preview for seed 129547' });
  const scene = page.locator('canvas[data-coast="proposed"]');
  const sceneImage = () => scene.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const beforeBeach = await sceneImage();
  const initialField = await field.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await beach.fill('0');
  await expect.poll(() => field.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(initialField);
  await expect.poll(sceneImage).not.toBe(beforeBeach);
  await expect(inspector).toBeVisible();
  const guideCard = graph.getByRole('button', { name: 'Guides', exact: true });
  await guideCard.click();
  const inset = inspector.getByRole('slider', { name: 'Interior inset' });
  await expect(inset).toHaveAccessibleDescription(/deepest point/i);
  const paths = graph.getByRole('img', { name: 'Island guides preview for seed 129547' });
  const initialPaths = await paths.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const beforeInset = await sceneImage();
  await inset.fill('55');
  await expect.poll(() => paths.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(initialPaths);
  await expect.poll(sceneImage).not.toBe(beforeInset);
  await graph.getByRole('group', { name: 'Node canvas' }).click({ position: { x: 30, y: 430 } });
  await expect(inspector).toBeHidden();
  await expect(guideCard).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('slider', { name: 'Peak height' })).toHaveValue('62');
  await copy.click();
  await expect(header.getByRole('status')).toHaveText('Setup copied.');
  const json = JSON.parse((await page.locator('body').getAttribute('data-copied-setup'))!);
  expect(json).toMatchObject({
    schema: 'contours-v2/setup@1',
    nodes: [
      { id: 'base-shape', parameters: { seed: 129547, coastVariation: Number(variation), coastStrait: true } },
      { id: 'coast-distance', parameters: { beachReach: 0 } },
      { id: 'guides', parameters: { guideInset: 55, guideSetback: 2, guidePocket: 2 } },
      { id: 'ridged-noise', parameters: { noiseSeed: 129547, noiseScale: 104, noiseOctaves: 3 } },
      { id: 'terrain-output', parameters: { terrainRecipe: 0, topoHeight: 62, noiseGuideMix: 0 } },
    ],
    connections: [
      { from: 'base-shape', to: 'coast-distance' }, { from: 'coast-distance', to: 'guides' },
      { from: 'coast-distance', to: 'terrain-output' }, { from: 'guides', to: 'terrain-output' },
      { from: 'ridged-noise', to: 'terrain-output' },
    ],
    study: { topoHeight: 62 },
  });
  await page.reload();
  await page.goto(json.url);
  await open.click();
  await guideCard.click();
  await expect(inset).toHaveValue('55');
  await distance.click();
  await expect(beach).toHaveValue('0');
  await base.click();
  await expect(edge).toHaveValue(variation);
  await page.locator('body').evaluate(body => { body.setAttribute('data-clipboard-blocked', 'true'); });
  await copy.click();
  await expect(header.getByRole('status')).toContainText('Clipboard unavailable');
  const fallback = header.getByRole('textbox', { name: 'Terrain setup text' });
  await expect(fallback).toBeFocused();
  expect(JSON.parse(await fallback.inputValue()).nodes).toEqual(json.nodes);
});

test('Contours routes the seeded noise field through Terrain Output', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&seed=114949&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'guided');
  await expect(scene).not.toHaveAttribute('data-elevation-levels', '[]');
  const open = page.getByRole('button', { name: 'Open node editor' });
  await open.click();
  const graph = page.getByRole('region', { name: 'Terrain node editor' });
  const noiseWire = graph.locator('path[data-from="ridged-noise"][data-to="terrain-output"]');
  await expect(noiseWire).toHaveAttribute('data-inactive', '');
  const noise = graph.getByRole('img', { name: 'Ridged noise preview for seed 114949' });
  const output = graph.getByRole('img', { name: 'Terrain output preview for seed 114949' });
  const image = (locator: typeof scene) => locator.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const original = await Promise.all([noise, output, scene].map(image));
  expect(new Set(original).size).toBe(3);
  const shore = await scene.getAttribute('data-shape-shore-loops');
  await graph.getByRole('button', { name: 'Ridged Noise', exact: true }).click();
  await page.getByRole('slider', { name: 'Feature scale' }).fill('62');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'ridged-noise');
  await expect(noiseWire).not.toHaveAttribute('data-inactive');
  await expect.poll(() => image(noise)).not.toBe(original[0]);
  await expect.poll(() => image(output)).not.toBe(original[1]);
  await expect.poll(() => image(scene)).not.toBe(original[2]);
  await expect(scene).toHaveAttribute('data-shape-shore-loops', shore!);
  await graph.getByRole('button', { name: 'Terrain Output', exact: true }).click();
  const source = page.getByRole('combobox', { name: 'Height source' });
  await source.selectOption('0');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'guided');
  const guided = await image(output);
  await source.selectOption('1');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'ridged-noise');
  await expect.poll(() => image(output)).not.toBe(guided);
  const height = page.locator('.contours-node-inspector').getByRole('slider', { name: 'Peak height' });
  await height.fill('0');
  await expect(scene).toHaveAttribute('data-elevation-levels', '[]');
  await height.fill('45');
  await expect(scene).not.toHaveAttribute('data-elevation-levels', '[]');
  await page.getByRole('button', { name: 'Close node editor' }).click();
  await page.getByRole('combobox', { name: 'Relief mode' }).selectOption('elevation');
  await expect(scene).toHaveAttribute('data-elevation-surface', 'raised');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'ridged-noise');
  const originalElevation = await image(scene);
  await open.click();
  await graph.getByRole('button', { name: 'Ridged Noise', exact: true }).click();
  await page.getByRole('slider', { name: 'Feature scale' }).fill('149');
  await expect.poll(() => image(scene)).not.toBe(originalElevation);
});

test('Contours moves nodes independently of the canvas and keeps curved wires attached', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&seed=114949&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const open = page.getByRole('button', { name: 'Open node editor' });
  await open.click();
  const graph = page.locator('.contours-graph');
  const noise = graph.getByRole('button', { name: 'Ridged Noise', exact: true });
  const wire = graph.locator('path[data-from="ridged-noise"][data-to="terrain-output"]');
  const originalPath = await wire.getAttribute('d');
  const originalGraph = await graph.evaluate(el => getComputedStyle(el).transform);
  await expect(wire).toHaveAttribute('d', /^M .+ C /);
  const before = (await noise.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 - 60, before.y + before.height / 2 + 74, { steps: 4 });
  await expect(wire).not.toHaveAttribute('d', originalPath!);
  await page.mouse.up();
  const after = (await noise.boundingBox())!;
  expect(after.x - before.x).toBeCloseTo(-60, 0);
  expect(after.y - before.y).toBeCloseTo(74, 0);
  expect(await graph.evaluate(el => getComputedStyle(el).transform)).toBe(originalGraph);
  await expect(page.locator('canvas[data-coast="proposed"]')).toHaveAttribute('data-terrain-recipe', 'guided');
  const distanceFromSocket = await wire.evaluate((el: SVGPathElement) => {
    const port = el.closest('.contours-graph')!.querySelector('[data-node-id="ridged-noise"] .contours-node-socket')!.getBoundingClientRect();
    const start = el.getPointAtLength(0).matrixTransform(el.getScreenCTM()!);
    return Math.hypot(start.x - port.left - port.width / 2, start.y - port.top - port.height / 2);
  });
  expect(distanceFromSocket).toBeLessThan(1);
  await noise.press('ArrowRight');
  const moved = await graph.locator('[data-node-id="ridged-noise"]').evaluate(el => getComputedStyle(el).translate);
  const parameters = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
  expect(parameters.get('nodeLayout')).toMatch(/-?\d+,-?\d+/);
  await page.reload();
  await open.click();
  await expect.poll(() => graph.locator('[data-node-id="ridged-noise"]').evaluate(el => getComputedStyle(el).translate)).toBe(moved);
});

test('Contours updates both views while dragging and refines them on release', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&seed=129547&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Open node editor' }).click();
  await page.getByRole('region', { name: 'Terrain node editor' }).getByRole('button', { name: 'Guides', exact: true }).click();
  const scene = page.locator('canvas[data-coast="proposed"]');
  const inset = page.getByRole('slider', { name: 'Interior inset' });
  const guides = page.getByRole('img', { name: 'Island guides preview for seed 129547' });
  const distance = page.getByRole('img', { name: 'Coast distance preview for seed 129547' });
  const image = (locator: typeof scene) => locator.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const baseline = await image(scene);
  const paths = await image(guides);
  const distancePixels = await image(distance);
  const builds = await scene.getAttribute('data-clearance-builds');
  const step = Number(await scene.getAttribute('data-terrain-sample-step'));
  const boundary = await scene.evaluate(canvas => [
    canvas.dataset.shapeShoreLoops, canvas.dataset.shapeBeachLoops,
  ]);
  const { x, y, width, height } = (await inset.boundingBox())!;
  await page.mouse.move(x + width * 0.53, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.78, y + height / 2, { steps: 4 });
  await expect(scene).toHaveAttribute('data-terrain-quality', 'preview');
  expect(Number(await scene.getAttribute('data-terrain-sample-step'))).toBeGreaterThan(step);
  expect(await image(scene)).not.toBe(baseline);
  expect(await image(guides)).not.toBe(paths);
  expect(await image(distance)).toBe(distancePixels);
  await expect(scene).toHaveAttribute('data-clearance-builds', builds!);
  const drag = await image(scene);
  await page.mouse.up();
  await expect(scene).toHaveAttribute('data-terrain-quality', 'full');
  await expect(scene).toHaveAttribute('data-terrain-sample-step', String(step));
  await expect(scene).toHaveAttribute('data-clearance-builds', builds!);
  expect(await scene.evaluate(canvas => [
    canvas.dataset.shapeShoreLoops, canvas.dataset.shapeBeachLoops,
  ])).toEqual(boundary);
  const settled = await image(scene);
  expect(settled).not.toBe(drag);
  const finalInset = await inset.inputValue();
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('guideInset')).toBe(finalInset);
  await page.reload();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(scene).toHaveAttribute('data-terrain-quality', 'full');
  expect(await image(scene)).toBe(settled);
});

test('Contours keeps lowland elevation when peaks are lowered', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?contoursGraph=legacy&seed=58535&view=0&reliefMode=elevation&topography=1&topoInterval=7&topoSlope=8&topoHeight=66');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.locator('canvas[data-coast="proposed"]');
  const peaks = page.getByRole('slider', { name: 'Peak height', exact: true });
  const lowland = page.getByRole('slider', { name: 'Lowland height', exact: true });
  const relief = page.getByRole('checkbox', { name: 'Whole-island relief' });
  await expect(peaks).toHaveValue('66');
  await peaks.fill('0');
  await expect(page).toHaveURL(/[?&]topoHeight=0(?:&|$)/);
  await lowland.fill('14');
  await expect(page).toHaveURL(/[?&]topoLowlandHeight=14(?:&|$)/);
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(scene).toHaveAttribute('data-elevation-levels', '[7,14]');
  await relief.uncheck();
  await expect(scene).toHaveAttribute('data-elevation-levels', '[]');
  await expect(lowland).toBeDisabled();
  await page.reload();
  await expect(lowland).toHaveValue('14');
  await expect(relief).not.toBeChecked();
});

test('Contours scales Directional Distance at Terrain Output without changing the footprint', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/contours/index.html#/contours?seed=927319&reliefMode=elevation&waveMotion=still&cloudMotion=still&erosionDuration=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'pre-erosion');
  await expect(scene).toHaveAttribute('data-elevation-surface', 'raised');
  await page.getByRole('button', { name: 'Open node editor' }).click();
  const graph = page.getByRole('region', { name: 'Terrain node editor' });
  await expect(graph.locator('.contours-node-title')).toHaveText([
    'Base shape', 'Directional Distance', 'Erosion 2', 'Terrain Output',
  ]);
  await expect(graph.locator('.contours-graph-wires path')).toHaveCount(3);
  const field = (name: string) => graph.getByRole('img', { name: `${name} preview for seed 927319`, exact: true });
  const image = (locator: typeof scene) => locator.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const [footprint, distance, output] = ['Island mask', 'Directional distance', 'Terrain output'].map(field);
  const initialFootprint = await image(footprint);
  const initialHeight = await image(output);
  expect(await image(distance)).toBe(initialHeight);
  const island = await image(scene);
  const inspector = page.locator('.contours-node-inspector');
  await graph.getByRole('button', { name: 'Base shape', exact: true }).click();
  await expect(inspector.getByRole('slider', { name: 'Peak height' })).toHaveCount(0);
  const coastOptions = inspector.locator('.contours-coast-options');
  await expect(coastOptions).not.toHaveAttribute('open');
  await coastOptions.getByText('Coastline options', { exact: true }).click();
  await expect(coastOptions.getByRole('slider', { name: 'Edge variation' })).toBeVisible();
  await graph.getByRole('button', { name: 'Terrain Output', exact: true }).click();
  const peak = inspector.getByRole('slider', { name: 'Peak height', exact: true });
  await expect(peak).toHaveValue('45');
  await peak.fill('24');
  await expect.poll(() => image(output)).not.toBe(initialHeight);
  await expect(scene).toHaveAttribute('data-terrain-quality', 'full');
  await expect.poll(() => image(scene)).not.toBe(island);
  expect(await image(distance)).toBe(await image(output));
  expect(await image(footprint)).toBe(initialFootprint);
  const scaledHeight = await image(output);
  await page.reload();
  await page.getByRole('button', { name: 'Open node editor' }).click();
  await expect.poll(() => image(output)).toBe(scaledHeight);
  await graph.getByRole('button', { name: 'Close node editor' }).click();
  await page.getByRole('combobox', { name: 'Relief mode' }).selectOption('contours');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'pre-erosion');
  await expect(scene).toHaveAttribute('data-elevation-surface', 'off');
  await expect.poll(() => scene.getAttribute('data-elevation-levels')).not.toBe('[]');
  await page.getByRole('button', { name: 'Open node editor' }).click();
  await graph.getByRole('button', { name: 'Directional Distance', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Directions' })).toHaveValue('9');
  await page.getByRole('slider', { name: 'Skew' }).fill('0.29');
  await expect.poll(() => image(distance)).not.toBe(scaledHeight);
  expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('distanceSkew')).toBe('0.29');
});

test('Contours erodes the inland heightfield and keeps a reversible comparison', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => { document.body.dataset.copiedSetup = text; },
    });
  });
  await page.goto('./studies/contours/index.html#/contours?seed=114949&reliefMode=elevation&waveMotion=still&cloudMotion=still');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'erosion-2');
  await page.getByRole('button', { name: 'Open node editor' }).click();
  const graph = page.getByRole('region', { name: 'Terrain node editor' });
  const field = (name: string) => graph.getByRole('img', { name: `${name} preview for seed 114949`, exact: true });
  const image = (locator: typeof scene) => locator.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const [footprint, distance, erosion, output] = ['Island mask', 'Directional distance', 'Erosion 2', 'Terrain output'].map(field);
  const [mask, uncut, eroded, originalScene] = await Promise.all([footprint, distance, output, scene].map(image));
  expect(eroded).not.toBe(uncut);
  expect(await image(erosion)).toBe(eroded);
  await graph.getByRole('button', { name: 'Erosion 2', exact: true }).click();
  const map = page.getByRole('combobox', { name: 'Preview map' });
  await map.selectOption('wear');
  await expect.poll(() => image(erosion)).not.toBe(eroded);
  expect(await image(output)).toBe(eroded);
  await map.selectOption('height');
  const duration = page.getByRole('slider', { name: 'Duration', exact: true });
  await duration.fill('0');
  await expect(scene).toHaveAttribute('data-terrain-recipe', 'pre-erosion');
  await expect(scene).toHaveAttribute('data-terrain-quality', 'full');
  await expect.poll(() => image(output)).toBe(uncut);
  expect(await image(footprint)).toBe(mask);
  expect(await image(scene)).not.toBe(originalScene);
  await duration.fill('0.32');
  await expect(scene).toHaveAttribute('data-terrain-quality', 'full');
  await expect.poll(() => image(output)).toBe(eroded);
  await page.getByRole('button', { name: 'Copy setup' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-copied-setup', /"erosionDuration": 0.32/);
  const setup = JSON.parse((await page.locator('body').getAttribute('data-copied-setup'))!);
  expect(setup.nodes.find((node: { id: string }) => node.id === 'erosion-2')?.parameters.erosionDowncutting).toBe(0.48);
  expect(setup.connections).toContainEqual({ from: 'erosion-2', to: 'terrain-output', output: 'eroded-height' });
  await page.reload();
  await page.getByRole('button', { name: 'Open node editor' }).click({ timeout: 15000 });
  await expect.poll(() => image(output)).toBe(eroded);
});

test('Contours shares the Lighting V2 preset and accepts its URL overrides', async ({ page }) => {
  const asset = (study: string) => `./studies/${study}/index.html#/${study}`;
  const readLighting = async () => {
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    return page.evaluate(() => {
      const state = window.__pilot?.snapshot() as Record<string, unknown>;
      const { sun, sunEnabled, castShadows, skyCoolness, aoStrength, aoMultiplier, bounceStrength } = state;
      return { sun, sunEnabled, castShadows, skyCoolness, aoStrength, aoMultiplier, bounceStrength };
    });
  };
  await page.goto(asset('lighting'));
  const expected = await readLighting();
  expect(expected).toMatchObject({ sun: { azimuth: 50, elevation: 70 }, aoStrength: 100 });
  await page.goto(asset('contours'));
  expect(await readLighting()).toEqual(expected);
  await page.goto(`${asset('contours')}?sunAzimuth=135&aoStrength=0&terrainShadows=0`);
  expect(await readLighting()).toMatchObject({ sun: { azimuth: 135 }, aoStrength: 0, castShadows: false });
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'off');
  await expect(scene).toHaveAttribute('data-ao-strength', '0');
});

test('Base Shapes opens with the Card Placement lighting and cliff defaults', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/terrain/index.html#/base?seed=902479');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.locator('canvas[data-coast="proposed"]');
  await expect(scene).toHaveAttribute('data-cliff-mode', 'volume');
  await expect(scene).toHaveAttribute('data-terrain-shadows', 'hard');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(page.getByRole('checkbox', { name: 'Sun lighting', exact: true })).toBeChecked();
  await expect(page.getByRole('alert')).toBeHidden();
});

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

test('Lighting opens with the approved sun setup and preserves explicit overrides', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const slider = (name: string) => page.getByRole('slider', { name, exact: true });
  await expect(scene).toHaveAttribute('data-view', '2');
  await expect(page.getByRole('checkbox', { name: 'Sun lighting' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Light color' })).toHaveValue('custom');
  await expect(page.getByRole('combobox', { name: 'Terrain shadows' })).toHaveValue('contact');
  await page.getByText('Advanced', { exact: true }).click();
  for (const [name, value] of [
    ['Where the sun is', '50'], ['Sun height', '70'], ['Direct sunlight', '1.25'],
    ['Sunlight color', '0.5'], ['Light from the sky', '0.5'], ['Sky light color', '0'],
    ['Cast shadow depth', '1'], ['Cast shadow edges', '2'], ['Recess shading', '100'],
    ['Recess shading boost', '1'], ['Light reflected off the ground', '0'],
  ]) await expect(slider(name)).toHaveValue(value);
  await slider('Recess shading').fill('0');
  await expect(page).toHaveURL(/[?&]aoStrength=0(?:&|$)/);
  await page.reload();
  await expect(slider('Recess shading')).toHaveValue('0');
  await page.goto('./studies/lighting/index.html#/lighting?view=0&sunAzimuth=0&shadowMode=hard');
  await expect(scene).toHaveAttribute('data-view', '0');
  await expect(slider('Where the sun is')).toHaveValue('0');
  await expect(page.getByRole('combobox', { name: 'Terrain shadows' })).toHaveValue('hard');
  await page.getByRole('button', { name: 'Reset sun' }).click();
  await expect(slider('Where the sun is')).toHaveValue('50');
  await expect(scene).toHaveAttribute('data-view', '0');
  await expect(page.getByRole('combobox', { name: 'Terrain shadows' })).toHaveValue('hard');
});

test('Wrapping Banks supports sculpting, undo and redo, and returns to Home', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./studies/wrapping-banks/index.html');
  await expect(page).toHaveTitle('Wrapping Banks');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await expect(undo).toBeDisabled();
  await page.locator('.p-stage canvas').click();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();
  await expect(page.getByRole('alert')).toBeHidden();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.getByRole('link', { name: 'Wrapping Banks', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Lighting keeps the coastal scene fixed while the sun controls change the render', async ({ page }) => {
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&waveMotion=still&cloudMotion=still&seaFog=off&waves=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page).toHaveTitle('Lighting');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  await expect(panel.getByRole('slider')).toHaveCount(10);
  await expect(panel.getByRole('checkbox')).toHaveCount(1);
  await expect(panel.getByRole('combobox', { name: 'Terrain shadows' })).toHaveCount(1);
  await expect(panel.getByRole('combobox', { name: 'Light color' })).toHaveCount(1);
  await expect(panel.getByRole('button')).toHaveCount(1);
  await expect(panel.locator('details')).toHaveCount(1);
  await expect(panel.locator('input:not([type=range]):not([type=checkbox])')).toHaveCount(0);
  await expect(scene).toHaveAttribute('data-cliff-mode', 'volume');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  const before = await scene.evaluate((node: HTMLCanvasElement) => ({
    image: node.toDataURL(), terrain: node.dataset.terrainBakes, surf: node.dataset.surfBakes,
    reflection: node.dataset.reflectionBakes, launches: Number(node.dataset.surfLaunches),
  }));
  expect(before.launches).toBeGreaterThan(0);
  expect(before.reflection).toBe('1');
  const direction = panel.getByRole('slider', { name: 'Where the sun is' });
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
  await expect(direction).toHaveValue('50');
  await expect(scene).toHaveAttribute('data-sea-fog-pass', '2');
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(panel.getByRole('link', { name: 'Home' })).toHaveCount(0);
  await page.goto('./#/');
  const card = page.getByRole('link', { name: 'Lighting', exact: true });
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.locator('img').evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(808);
});

test('Lighting explains the active camera direction and unavailable controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&view=0&sunAzimuth=214&sunElevation=40&shadowMode=hard&aoStrength=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const direction = page.getByRole('slider', { name: 'Where the sun is' });
  const marker = page.locator('.lighting-sun-direction-marker');
  const map = page.locator('.lighting-sun-diagram canvas');
  expect(await map.evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!;
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 3 && value > 0);
  })).toBe(true);
  await expect(direction).toHaveAttribute('aria-valuetext', '214 degrees. Sun behind the island in this view.');
  const before = await marker.getAttribute('transform');
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(marker).not.toHaveAttribute('transform', before!);
  await expect(direction).toHaveValue('214');
  await expect(direction).toHaveAttribute('aria-valuetext', '214 degrees. Sun on the right in this view.');
  await expect(page).toHaveURL(/[?&]sunAzimuth=214(?:&|$)/);
  await direction.press('ArrowRight');
  await expect(direction).toHaveValue('215');
  const shadows = page.getByRole('group', { name: 'Cast shadows' });
  const edge = shadows.getByRole('slider', { name: 'Cast shadow edges' });
  await expect(edge).toBeDisabled();
  await expect(edge).toHaveAccessibleDescription('Choose Softer farther away to adjust the edges.');
  await shadows.getByRole('combobox', { name: 'Terrain shadows' }).selectOption({ label: 'Softer farther away' });
  await expect(edge).toBeEnabled();
  const advanced = page.locator('details').filter({ has: page.getByText('Advanced', { exact: true }) });
  const boost = advanced.getByRole('slider', { name: 'Recess shading boost' });
  await expect(boost).toBeHidden();
  await advanced.locator('summary').press('Enter');
  await expect(boost).toBeVisible();
  await expect(boost).toBeDisabled();
  await expect(boost).toHaveAccessibleDescription('Turn on Recess shading first.');
  await page.getByRole('slider', { name: 'Recess shading', exact: true }).fill('50');
  await expect(boost).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await direction.scrollIntoViewIfNeeded();
  const widths = await page.getByRole('complementary', { name: 'Study controls' }).evaluate(panel => ({
    panel: panel.scrollWidth, viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth,
  }));
  expect(widths.panel).toBeLessThanOrEqual(widths.viewport);
  expect(widths.page).toBe(widths.viewport);
});

test('Lighting keeps its sun guide in the header and shows height independently of direction', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&sunAzimuth=214&sunElevation=40');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const header = page.locator('.p-panel-header');
  const guide = header.getByRole('group', { name: 'Sun position' });
  await expect(header.getByRole('heading', { name: 'Lighting' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Home' })).toHaveCount(0);
  const top = (await guide.boundingBox())!.y;
  const direction = guide.locator('.lighting-sun-direction-marker');
  const height = guide.locator('.lighting-sun-height-marker');
  const directionPosition = await direction.getAttribute('transform');
  const readY = () => height.evaluate(node => (node as SVGGElement).transform.baseVal.getItem(0).matrix.f);
  const originalY = await readY();
  const heightSlider = page.getByRole('slider', { name: 'Sun height' });
  await heightSlider.fill('72');
  await expect(guide.getByText('Sun height · 72°')).toBeVisible();
  expect(await readY()).toBeLessThan(originalY);
  await expect(direction).toHaveAttribute('transform', directionPosition!);
  const warm = page.getByRole('slider', { name: 'Sunlight color' });
  const originalColor = await direction.evaluate(node => getComputedStyle(node).color);
  await warm.fill('1');
  await expect.poll(() => direction.evaluate(node => getComputedStyle(node).color)).not.toBe(originalColor);
  const intensity = page.getByRole('slider', { name: 'Direct sunlight' });
  const originalOpacity = await direction.evaluate(node => getComputedStyle(node).opacity);
  await intensity.fill('2');
  await expect.poll(() => direction.evaluate(node => Number(getComputedStyle(node).opacity))).toBeGreaterThan(Number(originalOpacity));
  const appearance = await guide.getAttribute('style');
  await page.getByRole('slider', { name: 'Sky light color' }).fill('0.4');
  await expect(guide).toHaveAttribute('style', appearance!);
  await page.getByRole('slider', { name: 'Light reflected off the ground' }).scrollIntoViewIfNeeded();
  expect((await guide.boundingBox())!.y).toBe(top);
  await expect(guide).toBeInViewport({ ratio: 1 });
  await intensity.fill('0');
  await expect(guide.getByText('Direct sunlight off')).toBeVisible();
  await expect(guide.locator('.lighting-sun-beam')).toHaveCSS('visibility', 'hidden');
  await page.getByRole('checkbox', { name: 'Sun lighting' }).uncheck();
  await expect(guide.getByText('Sun lighting off', { exact: true })).toBeVisible();
});

test('Lighting bounce adds local reflected light without changing the open water', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902486&view=0&waveMotion=still&cloudMotion=still&sunAzimuth=235&sunElevation=24&sunIntensity=1.35&skyFill=0.4&shadowMode=contact&shadowSoftness=3&sunWarmth=1&skyCoolness=0.75&aoStrength=65&aoMultiplier=3');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const bounce = page.getByRole('slider', { name: 'Light reflected off the ground' });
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
  await page.getByRole('slider', { name: 'Direct sunlight' }).fill('0');
  await expect(bounce).toBeDisabled();
  await expect(scene).toHaveAttribute('data-bounce-strength', '0');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Lighting AO affects exposed terrain sky fill independently of the sun and water', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&view=0&waveMotion=still&cloudMotion=still&sunAzimuth=235&sunElevation=24&sunIntensity=1.35&skyFill=0.4&shadowMode=contact&shadowSoftness=3&sunWarmth=1&skyCoolness=0.75&aoStrength=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const ambient = page.getByRole('slider', { name: 'Recess shading', exact: true });
  const multiplier = page.getByRole('slider', { name: 'Recess shading boost' });
  await page.getByText('Advanced', { exact: true }).click();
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
  await page.getByRole('slider', { name: 'Where the sun is' }).fill('220');
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(scene).toHaveAttribute('data-view', '1');
  await expect(scene).toHaveAttribute('data-ao-bakes', '1');
  await expect(scene).toHaveAttribute('data-terrain-bakes', '1');
  await page.getByRole('slider', { name: 'Light from the sky' }).fill('0');
  await expect(ambient).toBeDisabled();
  await expect(multiplier).toBeDisabled();
  await expect(scene).toHaveAttribute('data-ao-strength', '0');
  await expect(ambient).toHaveValue('65');
  await page.getByRole('slider', { name: 'Light from the sky' }).fill('0.4');
  await expect(scene).toHaveAttribute('data-ao-strength', '1.95');
  await page.reload();
  await expect(ambient).toHaveValue('65');
  await page.getByText('Advanced', { exact: true }).click();
  await expect(multiplier).toHaveValue('3');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('Lighting compares color presets without moving or rebuilding the shadows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&waveMotion=still&cloudMotion=still&sunAzimuth=235&sunElevation=24&sunIntensity=1.35&skyFill=0.4&shadowMode=contact&shadowSoftness=3');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const color = page.getByRole('combobox', { name: 'Light color' });
  const warmth = page.getByRole('slider', { name: 'Sunlight color' });
  const coolness = page.getByRole('slider', { name: 'Sky light color' });
  const image = () => scene.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  await color.selectOption('daylight');
  const neutral = await image();
  await color.selectOption('afternoon');
  await expect(warmth).toHaveValue('1');
  await expect(coolness).toHaveValue('0.75');
  expect(await image()).not.toBe(neutral);
  await expect(page.getByRole('slider', { name: 'Where the sun is' })).toHaveValue('235');
  await expect(page.getByRole('slider', { name: 'Sun height' })).toHaveValue('24');
  await expect(page.getByRole('slider', { name: 'Direct sunlight' })).toHaveValue('1.35');
  await expect(page.getByRole('slider', { name: 'Light from the sky' })).toHaveValue('0.4');
  await expect(page.getByRole('slider', { name: 'Cast shadow edges' })).toHaveValue('3');
  for (const layer of ['shadow', 'terrain', 'surf', 'reflection']) {
    await expect(scene).toHaveAttribute(`data-${layer}-bakes`, '1');
  }
  await coolness.fill('0.5');
  await expect(color).toHaveValue('custom');
  await page.reload();
  await expect(coolness).toHaveValue('0.5');
  await expect(color).toHaveValue('custom');
  await page.getByRole('button', { name: 'Reset sun' }).click();
  await expect(coolness).toHaveValue('0');
  await expect(warmth).toHaveValue('0.5');
  await expect(page.getByRole('combobox', { name: 'Terrain shadows' })).toHaveValue('contact');
});

test('Lighting compares hard and contact-hardening shadows without rebuilding the coast', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&view=0&waveMotion=still&cloudMotion=still&sunAzimuth=135&sunElevation=15&sunIntensity=1&sunWarmth=0.3&skyFill=0.3&skyCoolness=0.25&shadowMode=hard&aoStrength=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const scene = page.getByRole('img', { name: 'Lowlands lighting scene' });
  const mode = page.getByRole('combobox', { name: 'Terrain shadows' });
  const strength = page.getByRole('slider', { name: 'Cast shadow depth' });
  const softness = page.getByRole('slider', { name: 'Cast shadow edges' });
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
  await page.getByRole('slider', { name: 'Where the sun is' }).fill('40');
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
  await page.goto('./studies/lighting/index.html#/lighting?seed=902479&view=3&waveMotion=still&cloudMotion=still&sunAzimuth=238&sunElevation=12&sunIntensity=1&sunWarmth=0.3&skyFill=0.3&skyCoolness=0.25&shadowMode=contact&shadowSoftness=7.9&aoStrength=0');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  const mode = page.getByRole('combobox', { name: 'Terrain shadows' });
  const direction = page.getByRole('slider', { name: 'Where the sun is' });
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
