import { expect, test } from '@playwright/test';
import { DEFAULT_WATER_TRANSITION_SETTINGS, WATER_TRANSITION_FIELDS } from '../../src/world-family/render/island-water-transition-settings';

test.use({
  headless: true,
  launchOptions: { executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary' },
});

test('sidebar follows the water recipe with visible nested controls and stage dividers', async ({ page }, testInfo) => {
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  const recipe = page.locator('.water-recipe');
  await expect(recipe.getByRole('heading', { level: 2 })).toHaveText([
    '1. Shelf shape', '2. Edge distortion', '3. Edge smoothing',
    '4. Water colors', '5. Color grain', '6. Surface treatments', 'Reset controls',
  ]);
  const expectedGroups: Record<string, string[]> = {
    'Base width': ['reach'],
    'Broad width variation': ['shelfVariation', 'shelfScale'],
    'Pattern': ['seed'],
    'Coordinate distortion': ['warpStrength', 'warpScale'],
    'Flowing contours': ['channelStrength', 'channelScale', 'channelVariation', 'channelStretch'],
    'Fine detail': ['detailStrength', 'detailScale', 'detailVariation'],
    'Shoreline input': ['coastSmoothing'],
    'Boundary finish': ['edgeSoftness', 'contourSmoothing'],
    'Shallow to deep palette': ['shallow', 'middle', 'deep'],
    'Color bands': ['transitionDepth', 'middleBandWidth', 'deepDepth', 'blendSoftness'],
    'Grain strength': ['noiseShallow', 'noiseDeep'],
    'Grain size and motion': ['noiseScale', 'noiseSpeed'],
    'Wave tips': ['waveEndSoftness'],
  };
  for (const [name, keys] of Object.entries(expectedGroups)) {
    const group = recipe.getByRole('group', { name, exact: true });
    expect(await group.locator('[data-shelf-setting], [data-water-setting]').evaluateAll(inputs =>
      inputs.map(input => (input as HTMLInputElement).dataset.shelfSetting ?? (input as HTMLInputElement).dataset.waterSetting),
    )).toEqual(keys);
    for (const input of await group.locator('input').all()) {
      await input.scrollIntoViewIfNeeded();
      await expect(input).toBeVisible();
    }
  }
  await expect(recipe.locator('[data-shelf-setting]')).toHaveCount(16);
  await expect(recipe.locator('[data-water-setting]')).toHaveCount(12);
  expect(await recipe.locator('.water-recipe-stage + .water-recipe-stage').evaluateAll(stages =>
    stages.every(stage => getComputedStyle(stage).borderTopStyle === 'solid'),
  )).toBe(true);
  await expect(recipe.getByRole('group', { name: 'Playback', exact: true }).getByRole('button', { name: 'Animate water', exact: true })).toHaveCount(1);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.getByLabel('Shelf width', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`recipe-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const band = page.getByLabel('Middle-blue band width', { exact: true });
    await band.scrollIntoViewIfNeeded();
    await band.focus();
    await page.keyboard.press('ArrowRight');
    await expect(band).toHaveValue(width === 1440 ? '0.05' : '0.1');
    await page.screenshot({ path: testInfo.outputPath(`recipe-colors-${width}.png`) });
  }
});

test('middle-blue width is live, URL-persistent and independent of shelf width and edge softness', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  const canvas = page.locator('canvas[data-orbit-renderer="webgl"]');
  const scene = page.locator('.island-ocean-scene');
  const before = await canvas.evaluate(canvas => ({ ...canvas.dataset }));
  const initial = await scene.screenshot();
  await testInfo.attach('middle-band-default.png', { body: initial, contentType: 'image/png' });
  const input = page.getByLabel('Middle-blue band width', { exact: true });
  await input.focus();
  await page.keyboard.press('ArrowRight');
  await expect(input).toHaveValue('0.05');
  await input.fill('0.75');
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    waterSettings: { middleBandWidth: 0.75 },
    shelfSettings: DEFAULT_WATER_TRANSITION_SETTINGS,
    waterShapeRevision: 0,
  });
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('waterMiddleBandWidth')).toBe('0.75');
  const widened = await scene.screenshot();
  expect(widened.equals(initial)).toBe(false);
  await testInfo.attach('middle-band-wide.png', { body: widened, contentType: 'image/png' });
  const timings = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('[data-water-setting="middleBandWidth"]')!;
    const gl = document.querySelector<HTMLCanvasElement>('canvas[data-orbit-renderer="webgl"]')!.getContext('webgl')!;
    const timings: number[] = [];
    for (let i = 0; i < 60; i++) {
      const start = performance.now();
      input.value = String(i % 20 * 0.05);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      gl.finish();
      timings.push(performance.now() - start);
    }
    return timings.sort((a, b) => a - b);
  });
  console.info('GPU middle-blue width editing', JSON.stringify({
    edits: timings.length, median: timings[30], p95: timings[57], maximum: timings.at(-1),
  }));
  expect(timings[57]).toBeLessThan(80);
  await input.fill('0.75');
  const after = await canvas.evaluate(canvas => ({ ...canvas.dataset }));
  for (const key of ['waterBakes', 'shelfMaskPasses', 'orbitTriangles', 'shoreWaveTriangles']) {
    expect(after[key]).toBe(before[key]);
  }
  await page.screenshot({ path: testInfo.outputPath('middle-band-desktop.png') });
  await page.getByLabel('Shelf width', { exact: true }).fill('80');
  await page.getByLabel('Edge blend softness', { exact: true }).fill('10');
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('shelfEdgeSoftness')).toBe('10');
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect(input).toHaveValue('0.75');
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    waterSettings: { middleBandWidth: 0.75 },
    shelfSettings: { reach: 80, edgeSoftness: 10 },
  });
  await page.getByRole('button', { name: 'Reset shelf shape', exact: true }).click();
  await expect(input).toHaveValue('0.75');
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  await expect(input).toHaveValue('0');
  expect((await scene.screenshot()).equals(initial)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await input.scrollIntoViewIfNeeded();
  await expect(input).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('middle-band-mobile.png') });
  expect(errors).toEqual([]);
});

test('sustained shelf dragging completes on GPU without rebaking coast, sunlight or terrain', async ({ page }, testInfo) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/#/water?cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  const canvas = page.locator('canvas[data-orbit-renderer="webgl"]');
  await expect(canvas).toHaveAttribute('data-shelf-renderer', 'gpu');
  const result = await page.evaluate(async fields => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-orbit-renderer="webgl"]')!;
    const gl = canvas.getContext('webgl')!;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const before = { ...canvas.dataset };
    const longTasks: number[] = [];
    const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries().map(entry => entry.duration)));
    observer.observe({ type: 'longtask', buffered: false });
    const timings: { key: string; milliseconds: number }[] = [];
    const edit = async (key: string, value: number) => {
      const input = document.querySelector<HTMLInputElement>(`[data-shelf-setting="${key}"]`)!;
      const start = performance.now(), passes = Number(canvas.dataset.shelfMaskPasses);
      input.value = String(value);
      input.dispatchEvent(new Event(key === 'seed' ? 'change' : 'input', { bubbles: true }));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      gl.finish();
      if (Number(canvas.dataset.shelfMaskPasses) !== passes + 1) throw new Error(`Missing shelf pass for ${key}`);
      timings.push({ key, milliseconds: performance.now() - start });
    };
    for (const [key, , min, max] of fields) {
      await edit(key, min); await edit(key, max);
    }
    // Continue for multiple seconds, rather than measuring idle animation after a single edit.
    for (let i = 0; i < 180; i++) await edit('reach', 28 + i % 77);
    observer.disconnect();
    return {
      before, after: { ...canvas.dataset }, timings, longTasks, error: gl.getError(),
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string : gl.getParameter(gl.RENDERER) as string,
      width: canvas.width, height: canvas.height,
    };
  }, WATER_TRANSITION_FIELDS);
  const sorted = result.timings.filter(t => t.key !== 'seed').map(t => t.milliseconds).sort((a, b) => a - b);
  const metrics = {
    edits: result.timings.length, median: sorted[Math.floor(sorted.length / 2)],
    p95: sorted[Math.floor(sorted.length * .95)], maximum: sorted.at(-1),
    seed: result.timings.filter(t => t.key === 'seed').map(t => t.milliseconds),
    longTasks: result.longTasks, waterBakes: result.after.waterBakes,
    maskPasses: result.after.shelfMaskPasses,
    renderer: result.renderer, canvas: [result.width, result.height],
  };
  console.info('GPU shelf sustained editing', JSON.stringify(metrics));
  await testInfo.attach('shelf-edit-performance.json', { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
  expect(result.after.waterBakes).toBe(result.before.waterBakes);
  expect(result.after.orbitTriangles).toBe(result.before.orbitTriangles);
  expect(result.after.shoreWaveTriangles).toBe(result.before.shoreWaveTriangles);
  expect(result.error).toBe(0);
  expect(metrics.p95).toBeLessThan(80);
  expect(metrics.maximum).toBeLessThan(200);
  expect(Math.max(...metrics.seed)).toBeLessThan(500);
  expect(errors).toEqual([]);
});

test('all shelf shape controls render live, persist and reset independently', async ({ page }, testInfo) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: '1. Shelf shape', exact: true })).toBeVisible();
  await expect(page.locator('[data-shelf-setting]')).toHaveCount(WATER_TRANSITION_FIELDS.length);
  await page.screenshot({ path: testInfo.outputPath('shelf-desktop.png') });
  const scene = page.locator('.island-ocean-scene');
  const initial = await scene.screenshot();
  await page.getByLabel('Distortion amount', { exact: true }).fill('48');
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: { warpStrength: 48 }, waterShapeRevision: 1,
  });
  expect((await scene.screenshot()).equals(initial)).toBe(false);
  const chosen = { ...DEFAULT_WATER_TRANSITION_SETTINGS };
  for (const [key, label, min, max] of WATER_TRANSITION_FIELDS) {
    chosen[key] = DEFAULT_WATER_TRANSITION_SETTINGS[key] === min ? max : min;
    await page.getByLabel(label, { exact: true }).fill(String(chosen[key]));
    if (key === 'seed') await page.getByLabel(label, { exact: true }).press('Tab');
    await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
      shelfSettings: { [key]: chosen[key] },
    });
  }
  await page.getByLabel('Depth blend softness', { exact: true }).fill('0.4');
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('waterBlendSoftness')).toBe('0.4');
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: chosen, waterSettings: { blendSoftness: 0.4 },
    seed: 902486, heightComposition: [0], animated: false,
  });
  await page.getByRole('button', { name: 'Reset shelf shape', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: DEFAULT_WATER_TRANSITION_SETTINGS, waterSettings: { blendSoftness: 0.4 },
  });
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: DEFAULT_WATER_TRANSITION_SETTINGS, waterSettings: { blendSoftness: 0.65 },
  });
  expect((await scene.screenshot()).equals(initial)).toBe(true);
  expect(errors).toEqual([]);
});

test('water study keeps its fixed scene and exposes only water editing controls', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/water?mainRoad=1&seed=77&projection=plan&appearance=blockout&clouds=0');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Water study', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Project' })).toHaveCount(0);
  await expect(page.locator('.has-study-side-panel > .p-panel')).toBeVisible();
  await expect(page.locator('.view-hud-seed')).toHaveText('Seed 902486');
  await expect(page.locator('.view-hud-seed input, .study-viewport-strip')).toHaveCount(0);
  const hud = page.getByRole('group', { name: 'View controls', exact: true });
  await expect(hud.getByRole('group', { name: 'Island camera' }).getByRole('button')).toHaveCount(5);
  await expect(hud.locator('svg')).toHaveCount(3);
  await expect(page.getByRole('group', { name: 'Island layout' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Split view|3D|Top-down/ })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('water-hud-desktop.png') });
  await expect(page.getByRole('button', { name: 'Generate', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Island seed', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Sun and shadows|Main road|Surface diagnostics|Projection|Ascents/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Cloud shadows', exact: true })).toHaveCount(0);
  const scene = await page.evaluate(() => window.__pilot?.snapshot());
  expect(scene).toMatchObject({
    seed: 902486, projection: 'oblique', appearance: 'environment',
    cloudsEnabled: true, cloudReflectionsEnabled: true,
    heightComposition: [0], ascents: [],
    layers: { base: { visible: true }, uplands: { visible: true }, beaches: { visible: true }, seabed: { visible: true } },
  });
  expect(scene).not.toMatchObject({ mainRoad: expect.anything() });
  await page.getByRole('button', { name: 'Pause water', exact: true }).click();
  await page.getByLabel('Depth blend softness', { exact: true }).fill('40');
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    animated: false, waterSettings: { blendSoftness: 0.4 },
  });
  await page.getByRole('checkbox', { name: 'Cloud reflections', exact: true }).uncheck();
  await expect(page.getByRole('button', { name: 'Reset water treatments' })).toBeEnabled();
  await hud.getByRole('button', { name: 'Zoom in' }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({ camera: { zoom: 1.25 } });
  await hud.getByRole('button', { name: 'Fit' }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({ camera: { zoom: 1, x: 0, y: 0 } });
  await hud.getByRole('button', { name: 'Rotate island right' }).click();
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('view')).toBe('1');
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    seed: 902486, view: 1, animated: false, cloudsEnabled: true, cloudReflectionsEnabled: false,
    heightComposition: [0], ascents: [],
    waterSettings: { blendSoftness: 0.4 },
  });
  expect(new URL(page.url()).hash.startsWith('#/water?')).toBe(true);
  await page.getByRole('button', { name: 'Reset water treatments' }).click();
  await expect(page.getByRole('checkbox', { name: 'Cloud reflections', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    waterSettings: { blendSoftness: 0.65 },
  });
  expect(errors).toEqual([]);
});

test('water treatments stay usable on a narrow screen and keyboard rotation keeps the route', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const stage = (await page.locator('.p-stage').boundingBox())!;
  const hud = (await page.locator('.view-hud').boundingBox())!;
  expect(hud.x + hud.width / 2).toBeCloseTo(stage.x + stage.width / 2, 0);
  expect(stage.y + stage.height - hud.y - hud.height).toBeCloseTo(12, 0);
  const contour = page.getByLabel('Contour size', { exact: true });
  const before = Number(await contour.inputValue());
  await contour.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await contour.inputValue())).toBeGreaterThan(before);
  await expect.poll(async () => Number(new URLSearchParams(page.url().split('?')[1]).get('shelfChannelScale'))).toBeGreaterThan(24);
  await page.screenshot({ path: testInfo.outputPath('shelf-mobile.png') });
  await page.getByRole('checkbox', { name: 'Water Beach wash and foam', exact: true }).uncheck();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    layers: { water: { shoreFoam: false } },
  });
  const frame = page.getByLabel(/^Island viewport\./);
  await frame.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('view')).toBe('1');
  expect(new URL(page.url()).hash.startsWith('#/water?')).toBe(true);
});

test('the existing island route retains its full controls and optional roads', async ({ page }) => {
  await page.goto('/#/island?seed=902479&mainRoad=1&water=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sun and shadows', exact: true })).toHaveCount(1);
  await expect(page.locator('[data-shelf-setting]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    seed: 902479, mainRoad: { status: 'ready' },
  });
  expect(new URL(page.url()).hash.startsWith('#/island?')).toBe(true);
});
