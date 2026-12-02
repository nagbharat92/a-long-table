import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_WATER_TRANSITION_SETTINGS, WATER_TRANSITION_FIELDS } from '../../src/world-family/render/island-water-transition-settings';
import { WATER_NUMERIC_FIELDS } from '../../src/world-family/render/island-water-settings';
import { controlPosition, SHELF_SIZE_CONTROLS, WATER_SIZE_CONTROLS } from '../../src/water-study/controls';

async function showControl(page: Page, selector: string) {
  const panel = await page.locator(selector).evaluate(node => node.closest('[role="tabpanel"]')?.getAttribute('aria-labelledby'));
  if (panel) await page.locator(`#${panel}`).click();
}

async function shelfValue(page: Page, key: keyof typeof DEFAULT_WATER_TRANSITION_SETTINGS, value: number) {
  await showControl(page, `[data-shelf-setting="${key}"]`);
  const [, , min, max] = WATER_TRANSITION_FIELDS.find(field => field[0] === key)!;
  await page.locator(`[data-shelf-setting="${key}"]`).fill(String(key === 'seed' ? value : Number(controlPosition(value, min, max, SHELF_SIZE_CONTROLS.has(key)).toFixed(6))));
}

async function waterValue(page: Page, key: (typeof WATER_NUMERIC_FIELDS)[number][0], value: number) {
  await showControl(page, `[data-water-setting="${key}"]`);
  const [, , min, max] = WATER_NUMERIC_FIELDS.find(field => field[0] === key)!;
  await page.locator(`[data-water-setting="${key}"]`).fill(String(Number(controlPosition(value, min, key === 'transitionDepth' ? max - 0.1 : max, WATER_SIZE_CONTROLS.has(key)).toFixed(6))));
}

test.use({
  headless: true,
  launchOptions: { executablePath: '/Applications/Microsoft Edge Canary.app/Contents/MacOS/Microsoft Edge Canary' },
});

test('sidebar separates the water recipe into accessible tabs with nested controls', async ({ page }, testInfo) => {
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  const recipe = page.locator('.water-recipe');
  await expect(page.getByRole('tab')).toHaveText(['Shelf', 'Colors', 'Deep water', 'Waves', 'Surface']);
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  const expectedGroups: Record<string, string[]> = {
    'Base width': ['reach'],
    'Broad width variation': ['shelfVariation', 'shelfScale'],
    'Pattern': ['seed'],
    'Coordinate distortion': ['warpStrength', 'warpScale'],
    'Flowing contours': ['channelStrength', 'channelScale', 'channelVariation', 'channelStretch'],
    'Fine detail': ['detailStrength', 'detailScale', 'detailVariation'],
    'Shoreline input': ['coastSmoothing'],
    'Boundary finish': ['edgeSoftness', 'contourSmoothing'],
    'Shelf palette': ['shallow', 'middle'],
    'Color bands': ['transitionDepth', 'middleBandWidth'],
    'Grain strength': ['noiseShallow'],
    'Grain size and motion': ['noiseScale', 'noiseSpeed'],
    'Wave tips': ['waveEndSoftness'],
  };
  for (const [name, keys] of Object.entries(expectedGroups)) {
    await showControl(page, `[data-${name === 'Wave tips' || ['Shelf palette', 'Color bands', 'Grain strength', 'Grain size and motion'].includes(name) ? 'water' : 'shelf'}-setting="${keys[0]}"]`);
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
  await expect(recipe.locator('[data-water-setting]')).toHaveCount(WATER_NUMERIC_FIELDS.length + 2);
  expect(await recipe.locator('.water-recipe-stage + .water-recipe-stage').evaluateAll(stages =>
    stages.every(stage => getComputedStyle(stage).borderTopStyle === 'solid'),
  )).toBe(true);
  await page.getByRole('tab', { name: 'Waves', exact: true }).click();
  await expect(recipe.getByRole('group', { name: 'Playback', exact: true }).getByRole('button', { name: 'Animate water', exact: true })).toHaveCount(1);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await page.getByRole('tab', { name: 'Shelf', exact: true }).click();
    await page.getByLabel('Shelf width', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`recipe-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const band = page.getByLabel('Middle-blue band width', { exact: true });
    await page.getByRole('tab', { name: 'Colors', exact: true }).click();
    await band.scrollIntoViewIfNeeded();
    await band.focus();
    await page.keyboard.press('ArrowRight');
    await expect(band).toHaveValue(width === 1440 ? '1' : '2');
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
  await page.getByRole('tab', { name: 'Colors', exact: true }).click();
  await input.focus();
  await page.keyboard.press('ArrowRight');
  await expect(input).toHaveValue('1');
  await waterValue(page, 'middleBandWidth', 0.75);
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
  await waterValue(page, 'middleBandWidth', 0.75);
  const after = await canvas.evaluate(canvas => ({ ...canvas.dataset }));
  for (const key of ['waterBakes', 'shelfMaskPasses', 'orbitTriangles', 'shoreWaveTriangles']) {
    expect(after[key]).toBe(before[key]);
  }
  await page.screenshot({ path: testInfo.outputPath('middle-band-desktop.png') });
  await shelfValue(page, 'reach', 80);
  await shelfValue(page, 'edgeSoftness', 10);
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('shelfEdgeSoftness')).toBe('10');
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  expect(Number(await input.inputValue())).toBeCloseTo(controlPosition(0.75, 0, 0.95));
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    waterSettings: { middleBandWidth: 0.75 },
    shelfSettings: { reach: 80, edgeSoftness: 10 },
  });
  await page.getByRole('button', { name: 'Reset shelf shape', exact: true }).click();
  expect(Number(await input.inputValue())).toBeCloseTo(controlPosition(0.75, 0, 0.95));
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  await expect(input).toHaveValue('0');
  expect((await scene.screenshot()).equals(initial)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('tab', { name: 'Colors', exact: true }).click();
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
      const field = fields.find(field => field[0] === key)!;
      const [, , min, max] = field;
      const logarithmic = ['shelfScale', 'warpScale', 'channelScale', 'detailScale', 'channelStretch'].includes(key);
      input.value = String(key === 'seed' ? value : 100 * (logarithmic ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min)));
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
  await shelfValue(page, 'warpStrength', 48);
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: { warpStrength: 48 }, waterShapeRevision: 1,
  });
  expect((await scene.screenshot()).equals(initial)).toBe(false);
  const chosen = { ...DEFAULT_WATER_TRANSITION_SETTINGS };
  for (const [key, label, min, max] of WATER_TRANSITION_FIELDS) {
    chosen[key] = DEFAULT_WATER_TRANSITION_SETTINGS[key] === min ? max : min;
    await shelfValue(page, key, chosen[key]);
    if (key === 'seed') await page.getByLabel(label, { exact: true }).press('Tab');
    await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
      shelfSettings: { [key]: chosen[key] },
    });
  }
  await waterValue(page, 'noiseSpeed', 0.4);
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('waterNoiseSpeed')).toBe('0.4');
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: chosen, waterSettings: { noiseSpeed: 0.4 },
    seed: 902486, heightComposition: [0], animated: false,
  });
  await page.getByRole('button', { name: 'Reset shelf shape', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: DEFAULT_WATER_TRANSITION_SETTINGS, waterSettings: { noiseSpeed: 0.4 },
  });
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: DEFAULT_WATER_TRANSITION_SETTINGS, waterSettings: { noiseSpeed: 0.2 },
  });
  expect((await scene.screenshot()).equals(initial)).toBe(true);
  expect(errors).toEqual([]);
});

test('water study keeps its fixed scene and exposes only water editing controls', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/water?mainRoad=1&seed=77&projection=plan&appearance=blockout&clouds=0');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Water study', exact: true })).toBeVisible();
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
  await page.getByRole('tab', { name: 'Waves', exact: true }).click();
  await page.getByRole('button', { name: 'Pause water', exact: true }).click();
  await waterValue(page, 'noiseSpeed', 0.4);
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    animated: false, waterSettings: { noiseSpeed: 0.4 },
  });
  await page.getByRole('tab', { name: 'Surface', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Cloud reflections', exact: true }).uncheck();
  await expect(page.getByRole('button', { name: 'Reset water treatments' })).toBeEnabled();
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('view')).toBe('1');
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    seed: 902486, view: 1, animated: false, cloudsEnabled: true, cloudReflectionsEnabled: false,
    heightComposition: [0], ascents: [],
    waterSettings: { noiseSpeed: 0.4 },
  });
  expect(new URL(page.url()).hash.startsWith('#/water?')).toBe(true);
  await page.getByRole('button', { name: 'Reset water treatments' }).click();
  await expect(page.getByRole('checkbox', { name: 'Cloud reflections', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Reset water', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    waterSettings: { noiseSpeed: 0.2 },
  });
  expect(errors).toEqual([]);
});

test('water treatments stay usable on a narrow screen and keyboard rotation keeps the route', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/water?water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('Contour size', { exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  const position = controlPosition(24, 8, 100, true) + 1;
  await expect.poll(() => page.evaluate(() => window.__pilot?.snapshot())).toMatchObject({
    shelfSettings: { channelScale: Number((8 * (100 / 8) ** (position / 100)).toFixed(6)) },
  });
  await page.screenshot({ path: testInfo.outputPath('shelf-mobile.png') });
  await page.getByRole('tab', { name: 'Waves', exact: true }).click();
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

test('every art slider has full zero-to-100 travel and valid endpoints', async ({ page }) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/#/water?water=still&cloudMotion=still');
    await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
    await page.getByRole('tab', { name: 'Surface', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Water Surface highlights', exact: true }).check();
    const sliders = page.locator('.water-recipe input[type="range"]');
    await expect(sliders).toHaveCount(14 + WATER_NUMERIC_FIELDS.length);
    await expect(page.getByLabel('Depth blend softness', { exact: true })).toHaveCount(0);
    for (const input of await sliders.all()) {
      if (await input.getAttribute('data-water-setting') === 'causticStrength' || await input.getAttribute('data-water-setting') === 'refractionStrength') {
        await waterValue(page, 'seabedVisibility', 1);
      }
      const panel = await input.evaluate(node => node.closest('[role="tabpanel"]')!.getAttribute('aria-labelledby'));
      await page.locator(`#${panel}`).click();
      await expect(input).toHaveAttribute('min', '0');
      await expect(input).toHaveAttribute('max', '100');
      for (const endpoint of ['0', '100']) {
        await input.fill(endpoint);
        await expect(input).toHaveValue(endpoint);
        await expect(input).toHaveAttribute('aria-valuetext', `${endpoint} / 100`);
      }
    }
    await expect(page.getByRole('alert')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('shelf variation size has a visible effect and width reaches both extremes', async ({ page }, testInfo) => {
    await page.goto('/#/water?water=still&cloudMotion=still');
    await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
    const scene = page.locator('.island-ocean-scene');
    const difference = async (label: string) => {
      const control = page.getByLabel(label, { exact: true });
      await control.fill('0');
      const small = await scene.screenshot();
      await control.fill('100');
      const large = await scene.screenshot();
      await testInfo.attach(`${label}-0.png`, { body: small, contentType: 'image/png' });
      await testInfo.attach(`${label}-100.png`, { body: large, contentType: 'image/png' });
      return page.evaluate(async images => {
        const read = async (src: string) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width; canvas.height = image.height;
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const [a, b] = await Promise.all(images.map(read));
        let changed = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) >= 12) changed++;
        }
        return changed / (a.length / 4);
      }, [small, large].map(buffer => `data:image/png;base64,${buffer.toString('base64')}`));
    };
    expect(await difference('Shelf variation size')).toBeGreaterThan(0.01);
    expect(await difference('Shelf width')).toBeGreaterThan(0.05);
  });

  test('optional four-island view shares edits, resets and playback, and preserves independent rotation', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/#/water?water=still&cloudMotion=still');
    await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
    await page.getByRole('button', { name: 'Four islands', exact: true }).click();
    await expect(page.locator('.pilot[data-ready="true"] .study-grid')).toBeVisible({ timeout: 30000 });
    const cells = page.locator('[data-water-island]');
    await expect(cells).toHaveCount(4);
    await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
    await expect(page.locator('canvas[data-orbit-renderer="webgl"]')).toHaveCount(4);
    const boxes = await cells.evaluateAll(cells => cells.map(cell => {
      const { x, y, width, height } = cell.getBoundingClientRect();
      return { x, y, width, height };
    }));
    expect(boxes[0].y).toBe(boxes[1].y);
    expect(boxes[0].x).toBe(boxes[2].x);
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
    await page.getByLabel('Shelf width', { exact: true }).fill('100');
    await page.getByRole('tab', { name: 'Colors', exact: true }).click();
    await page.getByLabel('Middle-blue band width', { exact: true }).fill('100');
    const shared = async (state: Record<string, unknown>) => {
      await expect.poll(() => page.evaluate(() => (window.__pilot?.snapshot() as { islands: unknown[] }).islands))
        .toEqual(Array.from({ length: 4 }, () => expect.objectContaining(state)));
    };
    await shared({ shelfSettings: expect.objectContaining({ reach: 104 }), waterSettings: expect.objectContaining({ middleBandWidth: 0.95 }) });
    await page.getByRole('tab', { name: 'Waves', exact: true }).click();
    await page.getByRole('button', { name: 'Animate water', exact: true }).click();
    await shared({ animated: true });
    await page.getByRole('button', { name: 'Pause water', exact: true }).click();
    await shared({ animated: false });
    await page.getByRole('tab', { name: 'Surface', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Cloud reflections', exact: true }).uncheck();
    await shared({ cloudReflectionsEnabled: false });
    await cells.nth(1).getByRole('button', { name: 'Rotate island right' }).click();
    await expect.poll(() => page.evaluate(() => (window.__pilot?.snapshot() as { islands: { view: number }[] }).islands.map(island => island.view)))
      .toEqual([0, 1, 0, 0]);
    await page.screenshot({ path: testInfo.outputPath('four-islands-desktop.png') });
    await page.reload();
    await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible({ timeout: 60000 });
    await shared({ shelfSettings: expect.objectContaining({ reach: 104 }), waterSettings: expect.objectContaining({ middleBandWidth: 0.95 }), animated: false });
    await page.getByRole('button', { name: 'Reset shelf shape', exact: true }).click();
    await shared({ shelfSettings: DEFAULT_WATER_TRANSITION_SETTINGS });
    await page.getByRole('button', { name: 'Reset water', exact: true }).click();
    await shared({ waterSettings: expect.objectContaining({ middleBandWidth: 0 }) });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const stage = page.locator('.study-grid');
    expect(await stage.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
    await cells.nth(3).getByRole('button', { name: 'Rotate island right' }).scrollIntoViewIfNeeded();
    await expect(cells.nth(3).getByRole('button', { name: 'Rotate island right' })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('four-islands-mobile.png'), fullPage: true });
    const one = page.locator('.study-view-dock').getByRole('button', { name: 'One island', exact: true });
    await expect(one).toBeInViewport();
    await one.click();
    await expect(cells.filter({ visible: true })).toHaveCount(1);
    await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'One island', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  });

test('each island shows loading, regenerates without losing settings, and owns its camera', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const history: number[] = [];
    Object.assign(window, { waterLoadingHistory: history });
    new MutationObserver(() => {
      const busy = document.querySelectorAll('.study-cell[aria-busy="true"]').length;
      if (history.at(-1) !== busy) history.push(busy);
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
  });
  await page.goto('/#/water?waterView=grid&water=still&cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible({ timeout: 60000 });
  expect(await page.evaluate(() => (window as Window & { waterLoadingHistory?: number[] }).waterLoadingHistory)).toEqual(expect.arrayContaining([4, 3, 2, 1, 0]));
  const cells = page.locator('.study-cell');
  await expect(cells.locator('.study-loading:visible')).toHaveCount(0);
  await expect(page.locator('.p-session-controls').getByRole('button', { name: 'Zoom in', exact: true })).toHaveCount(0);
  await cells.nth(1).getByRole('button', { name: 'Zoom in', exact: true }).click();
  await cells.nth(1).getByRole('button', { name: 'Rotate island right', exact: true }).click();
  const snapshots = () => page.evaluate(() => (window.__pilot?.snapshot() as {
    islands: { seed: number; view: number; zoom: number; waterSettings: object; shelfSettings: object }[];
  }).islands);
  await expect.poll(async () => (await snapshots()).map(island => island.view)).toEqual([0, 1, 0, 0]);
  expect((await snapshots()).map(island => island.zoom)).toEqual([1, expect.any(Number), 1, 1]);
  await expect.poll(async () => (await snapshots())[1].zoom).toBeGreaterThan(1);
  await waterValue(page, 'noiseDeep', 12);
  await shelfValue(page, 'reach', 80);
  await expect.poll(async () => (await snapshots()).map(island => island.shelfSettings)).toEqual(
    Array.from({ length: 4 }, () => expect.objectContaining({ reach: 80 })),
  );
  const before = await snapshots();
  const generate = page.getByRole('button', { name: 'Generate four random islands', exact: true });
  await generate.click();
  await expect(generate).toBeEnabled({ timeout: 60000 });
  const after = await snapshots();
  expect(new Set(after.map(island => island.seed)).size).toBe(4);
  for (const [index, island] of after.entries()) {
    expect(before.map(previous => previous.seed)).not.toContain(island.seed);
    expect(island.waterSettings).toEqual(before[index].waterSettings);
    expect(island.shelfSettings).toEqual(before[index].shelfSettings);
    expect(island.view).toBe(before[index].view);
    expect(island.zoom).toBe(before[index].zoom);
    const seedLabel = cells.nth(index).locator('.view-hud-seed');
    if (index === 0) {
      await expect(page.locator('.study-seed-form').getByRole('textbox')).toHaveValue(String(island.seed));
      await expect(seedLabel).toBeHidden();
    } else await expect(seedLabel).toHaveText(`Seed ${island.seed}`);
  }
  expect(new URLSearchParams(page.url().split('?')[1]).get('waterSeeds')).toBe(after.map(island => island.seed).join(','));
  await cells.nth(1).getByRole('button', { name: 'Fit', exact: true }).click();
  expect((await snapshots()).map(island => island.zoom)).toEqual([1, 1, 1, 1]);
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 960 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const cell of await cells.all()) {
      const bounds = await cell.boundingBox();
      for (const control of await cell.locator('.view-hud-button').all()) {
        const box = await control.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height + 1);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`finished-grid-${width}.png`) });
  }
  await page.reload();
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible({ timeout: 60000 });
  expect((await snapshots()).map(island => island.seed)).toEqual(after.map(island => island.seed));
  await page.getByRole('button', { name: 'One island', exact: true }).click();
  await expect(cells.filter({ visible: true })).toHaveCount(1);
  const singleGenerate = page.getByRole('button', { name: 'Generate random island', exact: true });
  await expect(singleGenerate).toBeEnabled();
  await singleGenerate.click();
  await expect(singleGenerate).toBeEnabled({ timeout: 60000 });
  const single = (await snapshots())[0];
  expect(single.seed).not.toBe(after[0].seed);
  expect(single.waterSettings).toEqual(after[0].waterSettings);
  expect(single.shelfSettings).toEqual(after[0].shelfSettings);
  expect(errors).toEqual([]);
});

test('wave, deep-water and surface settings visibly update without rebuilding the island', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/water?cloudMotion=still');
  await expect(page.locator('.pilot[data-ready="true"]')).toBeVisible();
  await page.getByRole('tab', { name: 'Waves', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Water Waves', exact: true }).check();
  await expect.poll(() => page.locator('canvas[data-orbit-renderer="webgl"]').evaluate(canvas => Number(canvas.dataset.waterTime))).toBeGreaterThan(0.25);
  await page.getByRole('button', { name: 'Pause water', exact: true }).click();
  await page.getByRole('tab', { name: 'Surface', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Water Surface highlights', exact: true }).check();
  const canvas = page.locator('canvas[data-orbit-renderer="webgl"]');
  const before = await canvas.evaluate(canvas => ({ ...canvas.dataset }));
  const fields = ['waveSpeed', 'waveScale', 'waveStrength', 'foamStrength', 'rippleStrength', 'reflectionStrength', 'seabedVisibility', 'causticStrength', 'refractionStrength', 'surfaceHighlightStrength'] as const;
  for (const key of fields) {
    await page.getByRole('button', { name: 'Reset water', exact: true }).click();
    await showControl(page, `[data-water-setting="${key}"]`);
    const input = page.locator(`[data-water-setting="${key}"]`);
    await input.fill('0');
    const minimum = await canvas.screenshot();
    await input.fill('100');
    const maximum = await canvas.screenshot();
    expect(maximum.equals(minimum), `${key} should change the rendered water`).toBe(false);
    await testInfo.attach(`${key}-minimum.png`, { body: minimum, contentType: 'image/png' });
    await testInfo.attach(`${key}-maximum.png`, { body: maximum, contentType: 'image/png' });
    const [, parameter, , max] = WATER_NUMERIC_FIELDS.find(field => field[0] === key)!;
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get(parameter)).toBe(String(max));
  }
  const after = await canvas.evaluate(canvas => ({ ...canvas.dataset }));
  for (const key of ['waterBakes', 'shelfMaskPasses', 'orbitTriangles', 'shoreWaveTriangles']) expect(after[key]).toBe(before[key]);
  expect(errors).toEqual([]);
});
