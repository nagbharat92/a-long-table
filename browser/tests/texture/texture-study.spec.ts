import { expect, test, type Page } from '@playwright/test';
import { BEACH_PALETTE, SEABED_PALETTE } from '../../src/texture-study/palettes';
import { SEABED_COLORS } from '../../src/texture-study/seabed-settings';
import { BEACH_COLORS, DEFAULT_BEACH_SETTINGS, SIMPLE_SAND_COLOR, SIMPLE_SAND_INDEX } from '../../src/texture-study/beach-settings';
import { DEFAULT_GROUND_COLOR, groundColorRgb } from '../../src/texture-study/settings';
import { CLIFF_MULTIPLY_COLOR, DEFAULT_CLIFF_SETTINGS } from '../../src/texture-study/cliff-settings';

const canvas = (page: Page) => page.locator('[data-texture-renderer=gpu]');
const color = (page: Page) => page.getByLabel('Ground color', { exact: true });
const dither = (page: Page) => page.getByRole('checkbox', { name: 'Dither', exact: true });
const palettes = (page: Page) => page.getByRole('region', { name: 'Palettes' });
const cliffs = (page: Page) => page.getByRole('checkbox', { name: 'Procedural cliff material' });
const seabedColors = SEABED_PALETTE.map(groundColorRgb);
const colorOffsets = ([r, g, b]: readonly number[]) => `${g - r},${b - g}`;
const seabedOffsets = new Set(seabedColors.map(colorOffsets));
const isSeabed = (rgb: number[]) => seabedOffsets.has(colorOffsets(rgb));

async function open(page: Page, query = '') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const params = new URLSearchParams(query);
  params.set('waterPlane', '0');
  params.set('clouds', '0');
  await page.goto(`/#/textures?${params}`);
  await expect(page.locator('[data-ready=true]')).toBeVisible();
  await expect(canvas(page)).toBeVisible();
}

async function pixels(page: Page, stride = 64): Promise<number[]> {
  return canvas(page).evaluate((node, stride) => {
    if (!(node instanceof HTMLCanvasElement)) throw new Error('Expected the Lowlands canvas.');
    const gl = node.getContext('webgl2')!;
    const data = new Uint8Array(node.width * node.height * 4);
    gl.readPixels(0, 0, node.width, node.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const sample: number[] = [];
    for (let i = 0; i < data.length; i += stride) sample.push(data[i], data[i + 1], data[i + 2]);
    return sample;
  }, stride);
}

async function afterRedraw(page: Page, stride?: number): Promise<number[]> {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return pixels(page, stride);
}

test('ground color recolors the upper land without changing the cliff material or seabed', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page, '?beachReach=0&rockRimReach=0');
  await expect(color(page)).toHaveValue('#88975c');
  await expect(canvas(page)).toHaveAttribute('data-lowlands-revision', 'v2');
  await expect(canvas(page)).toHaveAttribute('data-grid-unit', '2');
  const before = await pixels(page);
  await page.screenshot({ path: testInfo.outputPath('texture-desktop.png'), fullPage: true });
  await color(page).fill('#ff0080');
  await expect(page).toHaveURL(/textureColor=%23ff0080/);
  const after = await afterRedraw(page);
  let land = 0, seabed = 0, cliff = 0, mismatches = 0;
  expect(after.length).toBe(before.length);
  for (let i = 0; i < before.length; i += 3) {
    const [r, g, b] = before.slice(i, i + 3);
    const [nextR, nextG, nextB] = after.slice(i, i + 3);
    const same = nextR === r && nextG === g && nextB === b;
    if (isSeabed([r, g, b])) {
      seabed++;
      if (!same) mismatches++;
    } else if (same) {
      cliff++;
    } else {
      land++;
      if (!(nextG <= 12 && nextR > nextG && nextB > nextG)) mismatches++;
    }
  }
  expect(land).toBeGreaterThan(300);
  expect(seabed).toBeGreaterThan(100);
  expect(cliff).toBeGreaterThan(10);
  expect(mismatches).toBe(0);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  await expect(color(page)).toHaveValue('#ff0080');
  await expect(canvas(page)).toBeVisible();
  expect(await pixels(page)).toEqual(after);
  expect(errors).toEqual([]);
});

test('dither toggles across the whole island and persists without rebaking', async ({ page }, testInfo) => {
  await open(page, '?beachReach=0');
  await expect(dither(page)).not.toBeChecked();
  await dither(page).check();
  await expect(page).toHaveURL(/textureDither=1/);
  const on = await afterRedraw(page);
  await dither(page).uncheck();
  await expect(page).not.toHaveURL(/textureDither=/);
  const off = await afterRedraw(page);
  let changedLand = 0, changedSeabed = 0, changedCliffs = 0, changedBackground = 0, maxDelta = 0;
  expect(off.length).toBe(on.length);
  for (let i = 0; i < on.length; i += 3) {
    const [r, g, b] = off.slice(i, i + 3);
    const delta = Math.max(Math.abs(on[i] - r), Math.abs(on[i + 1] - g), Math.abs(on[i + 2] - b));
    if (!delta) continue;
    maxDelta = Math.max(maxDelta, delta);
    if (colorOffsets([r, g, b]) === colorOffsets(seabedColors[0])) {
      changedBackground++;
    } else if (isSeabed([r, g, b])) {
      changedSeabed++;
    } else if (Math.max(r, g, b) - Math.min(r, g, b) < 28) {
      // Gray stone with a warm or cool lighting tint, rather than grass or neutral seabed.
      changedCliffs++;
    } else changedLand++;
  }
  expect(maxDelta).toBeLessThanOrEqual(12);
  expect(changedBackground).toBe(0);
  expect(changedLand).toBeGreaterThan(300);
  expect(changedSeabed).toBeGreaterThan(100);
  expect(changedCliffs).toBeGreaterThan(10);
  await page.screenshot({ path: testInfo.outputPath('texture-dither-off.png'), fullPage: true });
  await page.reload();
  await expect(dither(page)).not.toBeChecked();
  expect(await pixels(page)).toEqual(off);
  await dither(page).focus();
  await page.keyboard.press('Space');
  await expect(dither(page)).toBeChecked();
  expect(await afterRedraw(page)).toEqual(on);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
});

test('horizontal cliff layers keep their palette below water and leave the beach and seabed alone', async ({ page }, testInfo) => {
  await open(page, '?view=2&textureLighting=unlit&textureDither=0&rockRimReach=0&rockWarmth=0&rockDarkeningHeight=0&rockBandCount=4');
  const stage = page.locator('.texture-lowlands');
  await stage.screenshot({ path: testInfo.outputPath('horizontal-layers.png') });
  await page.getByText('Cliff material', { exact: true }).click();
  await expect(page.getByLabel('Technique')).toHaveValue('layers');
  await expect(page.getByRole('slider', { name: 'Fine grain' })).toBeHidden();
  const opacity = page.getByRole('slider', { name: 'Darkening opacity (%)', exact: true });
  await opacity.fill('0');
  const layered = await afterRedraw(page, 8);
  await opacity.fill('100');
  const submerged = await afterRedraw(page, 8);
  const height = page.getByRole('slider', { name: 'Darkening height', exact: true });
  await height.press('Home');
  expect(await afterRedraw(page, 8)).toEqual(layered);
  await height.press('End');
  const fullyDarkened = await afterRedraw(page, 8);
  await cliffs(page).uncheck();
  const flat = await afterRedraw(page, 8);
  const brown = groundColorRgb(CLIFF_MULTIPLY_COLOR);
  const foundDry = new Set<string>();
  const foundSubmerged = new Set<string>();
  let sand = 0, seabed = 0, multiplied = 0;
  const sandTone = groundColorRgb(SIMPLE_SAND_COLOR).join();
  for (let i = 0; i < layered.length; i += 3) {
    const stone = layered.slice(i, i + 3);
    const before = stone.join();
    const dark = submerged.slice(i, i + 3).join();
    const full = fullyDarkened.slice(i, i + 3);
    const after = flat.slice(i, i + 3).join();
    const isMultiplied = (rgb: number[]) =>
      rgb.every((value, channel) => Math.abs(value - stone[channel] * brown[channel] / 255) <= 1);
    const onSeabed = isSeabed(flat.slice(i, i + 3));
    if (after === sandTone) sand++;
    if (onSeabed) seabed++;
    if (after === sandTone || onSeabed || before === after) {
      if (before !== after || dark !== before || full.join() !== before) throw new Error(`Rock changed an unrelated pixel at sample ${i / 3}.`);
    } else {
      if (!isMultiplied(full)) throw new Error(`The top setting missed a cliff pixel at sample ${i / 3}: ${before} → ${full}.`);
      if (before === dark) foundDry.add(before);
      else if (isMultiplied(submerged.slice(i, i + 3))) {
        foundSubmerged.add(before);
        multiplied++;
      }
    }
  }
  expect(sand).toBeGreaterThan(30);
  expect(seabed).toBeGreaterThan(100);
  expect(foundDry.size).toBeGreaterThanOrEqual(3);
  expect([...foundSubmerged].some(color => foundDry.has(color))).toBe(true);
  expect(multiplied).toBeGreaterThan(10);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
});

test('horizontal layer controls update the cliffs live, persist, and reset independently', async ({ page }, testInfo) => {
  await open(page, '?view=2&textureLighting=unlit&textureDither=0&rockMode=layers&rockRimReach=0&rockWarmth=0&beachReach=85');
  const summary = page.getByText('Cliff material', { exact: true });
  await summary.click();
  const base = page.getByLabel('Base rock color', { exact: true });
  const slider = (name: string) => page.getByRole('slider', { name, exact: true });
  const count = slider('Band count'), contrast = slider('Band contrast (%)'), bandNoise = slider('Band noise (%)');
  const seed = page.getByRole('spinbutton', { name: 'Band seed', exact: true });
  const height = slider('Darkening height'), darkening = slider('Darkening opacity (%)');
  const ledges = page.getByLabel('Lit ledge accents');
  await expect(ledges).toBeHidden();
  await expect(page.getByRole('slider', { name: /Band bend|Waterline breakup|Darkening offset/ })).toHaveCount(0);
  await expect(base).toHaveValue('#c8c2bc');
  await expect(count).toHaveValue('2');
  await expect(seed).toHaveValue('74');
  await expect(contrast).toHaveValue('39');
  await expect(bandNoise).toHaveValue('0');
  await expect(height).toHaveValue('1.1');
  await expect(height).toHaveAttribute('aria-valuetext', '1.1 units above beach level');
  await expect(darkening).toHaveValue('16');
  for (const [control, value] of [[base, '#ffe390'], [count, '7'], [seed, '34'],
    [contrast, '75'], [darkening, '60'], [height, '2.5']] as const) {
    const before = await pixels(page);
    await control.fill(value);
    expect(await afterRedraw(page)).not.toEqual(before);
  }
  await expect(page).not.toHaveURL(/rockBand[1-8]|rockBandStart|rockUnderwaterDarkening|rockWaterlineBreakup|rockBandBend|rockDarkeningOffset/);
  const straight = await afterRedraw(page, 8);
  await bandNoise.fill('80');
  await expect(page).toHaveURL(/rockBandNoise=80/);
  const broken = await afterRedraw(page, 8);
  await count.fill('0');
  const plainWalls = await afterRedraw(page, 8);
  await cliffs(page).uncheck();
  const bare = await afterRedraw(page, 8);
  let noisePixels = 0;
  for (let i = 0; i < straight.length; i += 3) {
    const sample = (frame: number[]) => frame.slice(i, i + 3).join();
    if (sample(straight) === sample(broken)) continue;
    noisePixels++;
    if (sample(plainWalls) === sample(bare)) {
      throw new Error(`Band noise changed a pixel outside the cliff material at ${i / 3}.`);
    }
  }
  expect(noisePixels).toBeGreaterThan(100);
  await cliffs(page).check();
  await count.fill('7');
  await bandNoise.fill('0');
  expect(await afterRedraw(page, 8)).toEqual(straight);
  await count.fill('0');
  const plain = await afterRedraw(page, 8);
  await contrast.fill('0');
  await count.fill('8');
  expect(await afterRedraw(page, 8)).toEqual(plain);
  await contrast.fill('75');
  expect(await afterRedraw(page, 8)).not.toEqual(plain);
  await count.fill('7');
  await darkening.fill('0');
  const undarkened = await afterRedraw(page, 8);
  await height.fill('-2.5');
  expect(await afterRedraw(page, 8)).toEqual(undarkened);
  await darkening.fill('60');
  const lower = await afterRedraw(page, 8);
  await height.fill('2.5');
  const higher = await afterRedraw(page, 8);
  let darker = 0;
  for (let i = 0; i < higher.length; i++) {
    if (higher[i] > lower[i]) throw new Error('Raising the darkening edge brightened a pixel.');
    if (higher[i] < lower[i]) darker++;
  }
  expect(darker).toBeGreaterThan(100);
  await height.fill('8');
  await bandNoise.fill('80');
  await expect(height).toHaveAttribute('aria-valuetext', '8 units above beach level');
  await expect(page).toHaveURL(/rockDarkeningHeight=8/);
  const adjusted = await afterRedraw(page, 8);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');

  await page.reload();
  await expect(canvas(page)).toBeVisible();
  expect(await pixels(page, 8)).toEqual(adjusted);
  await summary.click();
  await expect(base).toHaveValue('#ffe390');
  await expect(count).toHaveValue('7');
  await expect(seed).toHaveValue('34');
  await expect(contrast).toHaveValue('75');
  await expect(bandNoise).toHaveValue('80');
  await expect(height).toHaveValue('8');
  await expect(darkening).toHaveValue('60');
  await page.screenshot({ path: testInfo.outputPath('horizontal-layer-controls.png') });
  const technique = page.getByLabel('Technique');
  await technique.selectOption('volume');
  await expect(base).toBeHidden();
  await expect(ledges).toBeVisible();
  await expect(page).toHaveURL(/rockMode=volume/);
  await page.reload();
  await summary.click();
  await expect(technique).toHaveValue('volume');
  await technique.selectOption('layers');
  await expect(base).toHaveValue('#ffe390');
  expect(await afterRedraw(page, 8)).toEqual(adjusted);
  await page.getByRole('button', { name: 'Reset material', exact: true }).click();
  await expect(technique).toHaveValue('layers');
  await expect(base).toHaveValue('#c8c2bc');
  await expect(count).toHaveValue(String(DEFAULT_CLIFF_SETTINGS.layers.count));
  await expect(bandNoise).toHaveValue('0');
  await expect(height).toHaveValue('1.1');
  await expect(height).toHaveAttribute('aria-valuetext', '1.1 units above beach level');
  await expect(darkening).toHaveValue('16');
  await expect(page).not.toHaveURL(/rockBaseColor|rockBand|rockWaterlineBreakup|rockDarkening/);
  await expect(page).toHaveURL(/beachReach=85/);
});

test('the cliff techniques and noise controls change only exposed walls', async ({ page }, testInfo) => {
  await open(page, '?textureDither=0&rockRimReach=0&rockMode=volume');
  await page.getByText('Cliff material', { exact: true }).click();
  await expect(cliffs(page)).toBeChecked();
  const technique = page.getByLabel('Technique');
  await expect(technique).toHaveValue('volume');
  await expect(page.getByRole('slider', { name: 'Pattern seed', exact: true })).toHaveValue('52788');
  await expect(page.getByRole('slider', { name: 'Relief height', exact: true })).toHaveValue('0.189076834862385');
  await expect(page.getByRole('slider', { name: 'Stone warmth', exact: true })).toHaveValue('0.38');
  await expect(page.getByRole('slider')).toHaveCount(24);
  const volume = await pixels(page);
  await cliffs(page).uncheck();
  await expect(page).toHaveURL(/textureCliffs=0/);
  const original = await afterRedraw(page);
  let wallPixels = 0, untouchedSea = 0;
  const wall = new Set<number>();
  const differs = (a: number[], b: number[], i: number) => a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2];
  for (let i = 0; i < original.length; i += 3) {
    const [r, g, b] = original.slice(i, i + 3);
    if (isSeabed([r, g, b])) {
      untouchedSea++;
      expect(differs(volume, original, i)).toBe(false);
    }
    if (!differs(volume, original, i)) continue;
    expect(r !== g || g !== b).toBe(true);
    wall.add(i);
    wallPixels++;
  }
  expect(wallPixels).toBeGreaterThan(40);
  expect(untouchedSea).toBeGreaterThan(100);
  await expect(technique).toBeDisabled();
  await cliffs(page).check();
  await page.getByRole('slider', { name: 'Pattern seed', exact: true }).fill('314');
  await expect(page).toHaveURL(/rockPatternSeed=314/);
  const noise = await afterRedraw(page);
  expect(noise).not.toEqual(volume);
  await technique.selectOption('tile');
  await expect(canvas(page)).toHaveAttribute('data-cliff-tile-bakes', '1');
  await expect(page.getByRole('slider')).toHaveCount(26);
  const tile = await afterRedraw(page);
  expect(tile).not.toEqual(noise);
  for (let i = 0; i < original.length; i += 3) {
    if (!wall.has(i) && (differs(noise, original, i) || differs(tile, original, i))) {
      throw new Error(`Unexpected material change outside the cliff at sample ${i / 3}.`);
    }
  }
  await page.getByRole('slider', { name: 'Tile repeat size' }).fill('17');
  await expect(canvas(page)).toHaveAttribute('data-cliff-tile-bakes', '1');
  const wrapped = await afterRedraw(page);
  expect(wrapped).not.toEqual(tile);
  await page.getByRole('slider', { name: 'Domain warp' }).fill('0.78');
  await expect(canvas(page)).toHaveAttribute('data-cliff-tile-bakes', '2');
  const warped = await afterRedraw(page);
  expect(warped).not.toEqual(wrapped);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  expect(await pixels(page)).toEqual(warped);
  await page.getByText('Cliff material', { exact: true }).click();
  await expect(technique).toHaveValue('tile');
  await expect(page.getByRole('slider', { name: 'Pattern seed', exact: true })).toHaveValue('314');
  await expect(page.getByRole('slider', { name: 'Tile repeat size' })).toHaveValue('17');
  await page.screenshot({ path: testInfo.outputPath('texture-cliff-controls.png'), fullPage: true });
  await page.getByRole('button', { name: 'Reset material' }).click();
  await expect(technique).toHaveValue('tile');
  await expect(page.getByRole('slider', { name: 'Tile repeat size' })).toHaveValue('32');
  await expect(page.getByRole('slider', { name: 'Pattern seed', exact: true })).toHaveValue('52788');
  await expect(page.getByRole('slider', { name: 'Relief height', exact: true })).toHaveValue('0.189076834862385');
  await expect(page.getByRole('slider', { name: 'Stone warmth', exact: true })).toHaveValue('0.38');
  await expect(page).not.toHaveURL(/rockTileSize|rockWarp|rockPatternSeed/);
});

test('default volume keeps a separate soil fade and anchors the wet cliff edge to the waterline', async ({ page }, testInfo) => {
  await open(page, '?view=2&rockRimReach=0&waterPlaneOpacity=100&cloudReflections=0');
  const summary = page.getByText('Cliff material', { exact: true });
  await summary.click();
  const slider = (name: string) => page.getByRole('slider', { name, exact: true });
  const depth = slider('Soil cap depth'), cap = slider('Soil cap opacity (%)');
  const edge = slider('Darkening height'), opacity = slider('Darkening opacity (%)');
  const distortion = slider('Waterline distortion (%)');
  await expect(page.getByLabel('Technique')).toHaveValue('volume');
  await expect(slider('Block size')).toHaveValue('8.75');
  await expect(depth).toHaveValue('3.6');
  await expect(cap).toHaveValue('40');
  await expect(slider('Runoff staining')).toHaveValue('0.27');
  await expect(edge).toHaveAttribute('aria-valuetext', '0.4 units above beach level');
  await expect(distortion).toHaveValue('99');
  await expect(opacity).toHaveValue('14');
  await expect(slider('Fine grain')).toHaveValue('0');
  await expect(slider('Stone variation')).toHaveValue('0.57');
  await expect(slider('Stone warmth')).toHaveValue('0.38');
  await expect(slider('World pixel size')).toHaveValue('0');
  await page.locator('.texture-lowlands').screenshot({ path: testInfo.outputPath('world-space-volume.png') });

  await opacity.fill('0');
  const capped = await afterRedraw(page, 8);
  await cap.fill('0');
  const uncapped = await afterRedraw(page, 8);
  expect(uncapped).not.toEqual(capped);
  await expect(depth).toHaveValue('3.6');
  await depth.fill('0');
  await cap.fill('100');
  expect(await afterRedraw(page, 8)).toEqual(uncapped);

  await page.getByText('Water and clouds', { exact: true }).click();
  const showPlane = page.getByRole('checkbox', { name: 'Show water plane' });
  await showPlane.check();
  const flooded = await afterRedraw(page, 8);
  await opacity.fill('100');
  await showPlane.uncheck();
  await edge.fill('0');
  await distortion.fill('0');
  const straight = await afterRedraw(page, 8);
  await distortion.press('End');
  const distorted = await afterRedraw(page, 8);
  await showPlane.check();
  const distortedWithWater = await afterRedraw(page, 8);
  const tint = groundColorRgb('#478DA4');
  const differs = (a: number[], b: number[], i: number) => [0, 1, 2].some(c => a[i + c] !== b[i + c]);
  let visibleVariation = 0, flatWater = 0, changedWater = 0, dryGaps = 0;
  for (let i = 0; i < flooded.length; i += 3) {
    if (tint.every((channel, c) => flooded[i + c] === channel)) {
      flatWater++;
      if (differs(flooded, distortedWithWater, i) || differs(straight, distorted, i)) changedWater++;
    } else if (differs(straight, distorted, i)) {
      visibleVariation++;
      if ([0, 1, 2].some(c => distorted[i + c] > straight[i + c])) dryGaps++;
    }
  }
  expect(flatWater).toBeGreaterThan(300);
  expect(changedWater).toBe(0);
  expect(dryGaps).toBe(0);
  expect(visibleVariation).toBeGreaterThan(50);
  await edge.focus();
  await page.keyboard.press('End');
  await expect(edge).toHaveValue('12');
  const raised = await afterRedraw(page, 8);
  expect(raised).not.toEqual(distortedWithWater);
  await page.keyboard.press('Home');
  await expect(edge).toHaveValue('-5');
  expect(await afterRedraw(page, 8)).toEqual(flooded);
  await edge.fill('2.5');
  await cap.fill('35');
  await expect(page).toHaveURL(/rockCapOpacity=35.*rockWaterlineHeight=2.5.*rockWaterlineDistortion=100.*rockWaterlineOpacity=100/);
  const tuned = await afterRedraw(page, 8);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  expect(await pixels(page, 8)).toEqual(tuned);
  await summary.click();
  await expect(edge).toHaveAttribute('aria-valuetext', '2.5 units above beach level');
  await expect(distortion).toHaveValue('100');
  await expect(cap).toHaveValue('35');
  await page.getByRole('button', { name: 'Reset material' }).click();
  await expect(edge).toHaveAttribute('aria-valuetext', '0.4 units above beach level');
  await expect(distortion).toHaveValue('99');
  await expect(opacity).toHaveValue('14');
});

test('cliff rim controls change exposed tops without repainting walls, beach, or water', async ({ page }, testInfo) => {
  await open(page, '?textureDither=0&seaDither=70');
  await page.getByText('Cliff material', { exact: true }).click();
  const reach = page.getByRole('slider', { name: 'Rim reach (units)', exact: true });
  const noise = page.getByRole('slider', { name: 'Rim noise (%)', exact: true });
  await expect(reach).toHaveValue('1');
  await expect(noise).toHaveValue('0');
  const defaults = await pixels(page);
  await reach.fill('0');
  const wallsOnly = await afterRedraw(page);
  const differs = (a: number[], b: number[], i: number) => a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2];
  await color(page).fill('#ff0080');
  const recolored = await afterRedraw(page);
  await color(page).fill(DEFAULT_GROUND_COLOR);
  function rimPixels(frame: number[]) {
    let changed = 0;
    for (let i = 0; i < frame.length; i += 3) {
      if (!differs(frame, wallsOnly, i)) continue;
      if (!differs(recolored, wallsOnly, i) || isSeabed(wallsOnly.slice(i, i + 3))) {
        throw new Error(`Rim changed a sample outside the rocky top at ${i / 3}.`);
      }
      changed++;
    }
    return changed;
  }
  const defaultPixels = rimPixels(defaults);
  expect(defaultPixels).toBeGreaterThan(30);
  await reach.fill('3');
  const narrow = await afterRedraw(page);
  await reach.fill('12');
  const uniform = await afterRedraw(page);
  const full = rimPixels(uniform);
  expect(full).toBeGreaterThan(defaultPixels);
  await noise.fill('100');
  const edited = await afterRedraw(page);
  expect(rimPixels(edited)).toBeLessThan(full);
  const missingRim = [];
  for (let i = 0; i < narrow.length; i += 3) {
    if (differs(narrow, wallsOnly, i) && !differs(edited, wallsOnly, i)) missingRim.push(i / 3);
  }
  expect(rimPixels(narrow)).toBeGreaterThan(20);
  expect(missingRim).toEqual([]);
  await noise.fill('0');
  expect(await afterRedraw(page)).toEqual(uniform);
  await noise.fill('100');
  await expect(page).toHaveURL(/rockRimReach=12&rockRimNoise=100/);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  expect(await pixels(page)).toEqual(edited);
  await page.getByText('Cliff material', { exact: true }).click();
  await page.getByLabel('Technique').selectOption('tile');
  const tileRim = await afterRedraw(page);
  await reach.fill('0');
  expect(await afterRedraw(page)).not.toEqual(tileRim);
  await expect(canvas(page)).toHaveAttribute('data-cliff-tile-bakes', '1');
  await page.getByLabel('Technique').selectOption('layers');
  await page.getByRole('button', { name: 'Reset material' }).click();
  await expect(reach).toHaveValue('1');
  await expect(page).not.toHaveURL(/rockRim/);
  await expect(page).toHaveURL(/seaDither=70/);
  expect(await afterRedraw(page)).toEqual(defaults);
  await reach.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('cliff-rim.png') });
});

test('lit ledge accents brighten only a sparse subset of cliff faces', async ({ page }, testInfo) => {
  await open(page, '?view=0&rockMode=volume');
  const cliffPanel = page.getByText('Cliff material', { exact: true });
  const accents = page.getByRole('checkbox', { name: 'Lit ledge accents' });
  const rim = page.getByRole('slider', { name: 'Rim reach (units)', exact: true });
  const lighting = page.getByRole('combobox', { name: 'Lighting', exact: true });
  const stride = 8;
  await cliffPanel.click();
  await expect(accents).not.toBeChecked();
  await expect(rim).toHaveValue('1');
  const baseline = await pixels(page, stride);
  const stage = page.locator('.texture-lowlands');
  await stage.screenshot({ path: testInfo.outputPath('current-cliff.png') });
  await accents.check();
  await expect(page).toHaveURL(/rockEdgeAccents=1/);
  const accented = await afterRedraw(page, stride);
  await stage.screenshot({ path: testInfo.outputPath('accented-cliff.png') });
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  await expect(page.locator('[data-ready=true]')).toBeVisible();
  await cliffPanel.click();
  await expect(accents).toBeChecked();
  expect(await pixels(page, stride)).toEqual(accented);
  await accents.uncheck();
  expect(await afterRedraw(page, stride)).toEqual(baseline);
  await rim.fill('0');
  const onlyWalls = await afterRedraw(page, stride);
  await cliffs(page).uncheck();
  await expect(accents).toBeDisabled();
  const flatWalls = await afterRedraw(page, stride);
  let facePixels = 0, accentsPixels = 0, maxLift = 0;
  const differs = (a: number[], b: number[], i: number) => a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2];
  for (let i = 0; i < baseline.length; i += 3) {
    const face = differs(onlyWalls, flatWalls, i);
    if (face) facePixels++;
    if (!differs(baseline, accented, i)) continue;
    if (!face) throw new Error(`Ledge accent changed a non-wall sample at ${i / 3}.`);
    const lifts = [0, 1, 2].map(channel => accented[i + channel] - baseline[i + channel]);
    if (Math.min(...lifts) < 0) throw new Error(`Ledge accent darkened a sample at ${i / 3}.`);
    maxLift = Math.max(maxLift, ...lifts);
    accentsPixels++;
  }
  expect(accentsPixels).toBeGreaterThan(10);
  expect(accentsPixels).toBeLessThan(facePixels * 0.15);
  expect(maxLift).toBeGreaterThan(10);
  await cliffs(page).check();
  await lighting.selectOption('unlit');
  const unlit = await afterRedraw(page);
  await accents.check();
  expect(await afterRedraw(page)).toEqual(unlit);
  await page.getByRole('button', { name: 'Reset material' }).click();
  await expect(accents).not.toBeChecked();
  await expect(rim).toHaveValue('1');
  await expect(page).not.toHaveURL(/rockEdgeAccents/);
});

test('the seabed renders all five base colors and the open water matches the stage', async ({ page }) => {
  await open(page, '?textureDither=0');
  const sampled = await pixels(page);
  const counts = new Map<string, number>();
  for (let i = 0; i < sampled.length; i += 3) {
    const rgb = sampled.slice(i, i + 3).join(',');
    counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
  }
  for (const rgb of seabedColors) expect(counts.get(rgb.join(',')) ?? 0).toBeGreaterThan(10);
  await expect(page.locator('.texture-lowlands')).toHaveCSS('background-color', `rgb(${seabedColors[0].join(', ')})`);
});

test('all six palettes show their active swatches in order', async ({ page }) => {
  await open(page, '?beachStyle=banded');
  const expected = [
    ['Green ground', '#445231', '#5C6E3D', '#88975C', '#C1BEA1', '#DDD8BC'],
    ['Sea bed', ...SEABED_PALETTE],
    ['Yellow plains', '#A29538', '#B7A54B', '#D9BA5D', '#E7D6A4', '#F2EBDF'],
    ['Forest greens', '#080813', '#1C231B', '#2F3C23', '#49573A'],
    ['Cliff faces', '#757270', '#7B8083', '#8F8C8B', '#A8A6A4', '#B9B7B6'],
    ['Beach', ...BEACH_PALETTE],
  ];
  await expect(palettes(page).getByRole('list')).toHaveCount(expected.length);
  for (const [name, ...hexes] of expected) {
    const swatches = palettes(page).getByRole('list', { name, exact: true }).getByRole('listitem');
    await expect(swatches.locator('code')).toHaveText(hexes);
    const fills = await swatches.locator('.texture-swatch-chip').evaluateAll(chips => chips.map(chip => getComputedStyle(chip).backgroundColor));
    const rgb = hexes.map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
    expect(fills).toEqual(rgb.map(channels => `rgb(${channels.join(', ')})`));
  }
  await expect(palettes(page).getByRole('button')).toHaveCount(0);
});

test('seabed controls update their own layers, persist, and reset independently', async ({ page }, testInfo) => {
  await open(page, '?textureColor=%2388975d&textureDither=0&seaStepShade=0');
  await page.getByText('Seabed material', { exact: true }).click();
  const stepShade = page.getByRole('slider', { name: 'Step shading' });
  const seaDither = page.getByRole('slider', { name: 'Seabed dither' });
  await expect(seaDither).toBeDisabled();
  const before = await pixels(page);
  const expected = before.slice();
  const replacements = ['#102030', '#234567', '#335577', '#446688', '#557799'];
  for (const [index, [key, name]] of SEABED_COLORS.entries()) {
    const input = page.getByLabel(name, { exact: true });
    await expect(input).toHaveValue(SEABED_PALETTE[index].toLowerCase());
    await input.fill(replacements[index]);
    await expect(page).toHaveURL(new RegExp(`${key}=%23${replacements[index].slice(1)}`));
    const [oldR, oldG, oldB] = seabedColors[index];
    const [r, g, b] = groundColorRgb(replacements[index]);
    let matches = 0;
    for (let i = 0; i < before.length; i += 3) {
      if (before[i] !== oldR || before[i + 1] !== oldG || before[i + 2] !== oldB) continue;
      expected[i] = r; expected[i + 1] = g; expected[i + 2] = b;
      matches++;
    }
    expect(matches).toBeGreaterThan(10);
    expect(await afterRedraw(page)).toEqual(expected);
  }
  await expect(page.locator('.texture-lowlands')).toHaveCSS('background-color', 'rgb(16, 32, 48)');
  await expect(palettes(page).getByRole('list', { name: 'Sea bed' }).locator('code'))
    .toHaveText(replacements.map(hex => hex.toUpperCase()));
  await stepShade.fill('180');
  expect(await afterRedraw(page)).not.toEqual(expected);
  await dither(page).check();
  await seaDither.fill('0');
  const withoutSeaDither = await afterRedraw(page);
  await seaDither.fill('75');
  const edited = await afterRedraw(page);
  expect(edited).not.toEqual(withoutSeaDither);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  expect(await pixels(page)).toEqual(edited);
  await page.getByText('Seabed material', { exact: true }).click();
  await expect(stepShade).toHaveValue('180');
  await expect(seaDither).toHaveValue('75');
  await page.screenshot({ path: testInfo.outputPath('seabed-controls.png'), fullPage: true });
  await page.getByRole('button', { name: 'Reset seabed' }).click();
  await expect(stepShade).toHaveValue('100');
  await expect(seaDither).toHaveValue('100');
  await expect(page).not.toHaveURL(/sea[A-Z]/);
  await expect(color(page)).toHaveValue('#88975d');
});

test('old recipes and shape overrides leave the default island and color intact', async ({ page }) => {
  await open(page);
  const before = await pixels(page);
  await open(page, '?seed=11&coastStrait=0&coastGrid=4&texturePatchStrength=1&textureSand=%23ff0080&textureGrain=0.3');
  await expect(color(page)).toHaveValue(DEFAULT_GROUND_COLOR);
  expect(await pixels(page)).toEqual(before);
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(page).toHaveURL(/#\/textures\?textureColor=[^&]+&view=1&waterPlane=0&clouds=0$/);
  const rotated = await pixels(page);
  expect(rotated).not.toEqual(before);
  await page.reload();
  expect(await pixels(page)).toEqual(rotated);
});

test('unsupported graphics disables the material controls and explains why', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        return kind === 'webgl2' ? null : Reflect.apply(getContext, this, [kind, ...args]);
      },
    });
  });
  await page.goto('/#/textures');
  await expect(page.getByRole('status').filter({ hasText: 'requires WebGL 2' })).toBeVisible();
  await expect(color(page)).toBeDisabled();
  await expect(dither(page)).toBeDisabled();
  await page.getByText('Cliff material', { exact: true }).click();
  await expect(cliffs(page)).toBeDisabled();
  await expect(page.getByLabel('Technique')).toBeDisabled();
  await expect(page.getByRole('slider', { name: 'Rim reach (units)', exact: true })).toBeDisabled();
  await page.getByText('Seabed material', { exact: true }).click();
  await expect(page.getByLabel('Deep floor', { exact: true })).toBeDisabled();
  await expect(page.getByRole('slider', { name: 'Step shading' })).toBeDisabled();
  await page.getByText('Beach material', { exact: true }).click();
  await expect(page.getByLabel('Wet sand', { exact: true })).toBeDisabled();
  await expect(page.getByRole('slider', { name: 'Reach (%)', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reset beach' })).toBeDisabled();
  await page.getByText('Water and clouds', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Show water plane' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Animate clouds' })).toBeDisabled();
  await expect(canvas(page)).toHaveCount(0);
});

test('flat water preserves the exposed island and shares a moving cloud field', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/textures');
  await expect(canvas(page)).toBeVisible();
  await page.getByText('Water and clouds', { exact: true }).click();
  const showPlane = page.getByRole('checkbox', { name: 'Show water plane' });
  const shadows = page.getByRole('checkbox', { name: 'Cloud shadows' });
  const reflections = page.getByRole('checkbox', { name: 'Cloud reflections' });
  const animate = page.getByRole('checkbox', { name: 'Animate clouds' });
  await expect(showPlane).toBeChecked();
  await expect(shadows).toBeChecked();
  await expect(reflections).toBeChecked();
  await expect(animate).toBeChecked();
  const still = await pixels(page);
  expect(await afterRedraw(page)).toEqual(still);
  await page.screenshot({ path: testInfo.outputPath('textures-water-desktop.png') });

  await shadows.uncheck();
  const reflected = await afterRedraw(page);
  await reflections.uncheck();
  const tinted = await afterRedraw(page);
  await showPlane.uncheck();
  await expect(reflections).toBeDisabled();
  const original = await afterRedraw(page);
  const tint = groundColorRgb('#478DA4');
  let exposed = 0, submerged = 0, reflectedPixels = 0, shadowPixels = 0, incorrect = 0;
  for (let i = 0; i < original.length; i += 3) {
    const same = (a: number[], b: number[]) => a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2];
    if (same(original, tinted)) {
      exposed++;
      if (!same(reflected, tinted)) incorrect++;
      if (!same(still, reflected)) shadowPixels++;
    } else {
      submerged++;
      if ([0, 1, 2].some(c => Math.abs(tinted[i + c] - (original[i + c] * 0.64 + tint[c] * 0.36)) > 1)) incorrect++;
      if (!same(reflected, tinted)) reflectedPixels++;
    }
  }
  expect(incorrect).toBe(0);
  expect(exposed).toBeGreaterThan(300);
  expect(submerged).toBeGreaterThan(300);
  expect(reflectedPixels).toBeGreaterThan(50);
  expect(shadowPixels).toBeGreaterThan(50);

  await showPlane.check();
  await reflections.check();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(async () => (await pixels(page)).some((value, i) => value !== reflected[i])).toBe(true);
  await animate.uncheck();
  await expect(page).toHaveURL(/cloudMotion=still/);
  const paused = await afterRedraw(page);
  expect(await afterRedraw(page)).toEqual(paused);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  await page.getByText('Water and clouds', { exact: true }).click();
  await expect(animate).not.toBeChecked();
  await expect(shadows).not.toBeChecked();
  expect(await pixels(page)).toEqual(reflected);
  expect(errors).toEqual([]);
});

test('the raised water reaches the sandy slope and meets the zero-height cliff darkening edge', async ({ page }) => {
  await open(page, '?view=2&textureLighting=unlit&textureDither=0&rockRimReach=0&rockDarkeningHeight=0&rockDarkeningOpacity=0&waterPlaneOpacity=100&cloudReflections=0');
  const before = await pixels(page, 8);
  await page.getByText('Water and clouds', { exact: true }).click();
  const showPlane = page.getByRole('checkbox', { name: 'Show water plane' });
  await showPlane.check();
  const flooded = await afterRedraw(page, 8);
  await showPlane.uncheck();
  await page.getByText('Cliff material', { exact: true }).click();
  await page.getByRole('slider', { name: 'Darkening opacity (%)', exact: true }).fill('100');
  const darkened = await afterRedraw(page, 8);
  const tint = groundColorRgb('#478DA4');
  const multiplier = groundColorRgb(CLIFF_MULTIPLY_COLOR);
  const sand = groundColorRgb(SIMPLE_SAND_COLOR).join();
  const ground = groundColorRgb(DEFAULT_GROUND_COLOR).join();
  let wetSand = 0, darkWall = 0, dryGround = 0;
  for (let i = 0; i < before.length; i += 3) {
    const original = before.slice(i, i + 3);
    const wet = tint.every((channel, c) => flooded[i + c] === channel);
    if (wet && original.join() === sand) wetSand++;
    if (!wet && original.join() === ground) dryGround++;
    if (original.every((channel, c) => Math.abs(darkened[i + c] - channel * multiplier[c] / 255) <= 1)) {
      darkWall++;
      if (!wet) throw new Error(`A fully darkened cliff pixel was above the water at sample ${i / 3}.`);
    }
  }
  expect(wetSand).toBeGreaterThan(30);
  expect(dryGround).toBeGreaterThan(300);
  expect(darkWall).toBeGreaterThan(30);
});

test('beach reach uses the percentage range, stays off at zero, and preserves water', async ({ page }, testInfo) => {
  await open(page, '?textureDither=0&seaDither=60&textureColor=%2388975d&beachSand=%23ff00ff&beachMaxReach=0&beachEdgeOffset=-8&textureWarp=9');
  const summary = page.getByText('Beach material', { exact: true });
  await summary.click();
  const reach = page.getByRole('slider', { name: 'Reach (%)', exact: true });
  const sandColor = page.getByLabel('Sand color', { exact: true });
  await expect(summary.locator('..').getByRole('slider')).toHaveCount(1);
  await expect(reach).toHaveAttribute('min', '0');
  await expect(reach).toHaveAttribute('max', '100');
  const zero = await pixels(page);
  await expect(reach).toHaveValue('0');
  await sandColor.fill('#00ffff');
  expect(await afterRedraw(page)).toEqual(zero);
  await reach.fill('25');
  const narrow = await afterRedraw(page);
  await reach.press('End');
  await expect(reach).toHaveValue('100');
  const wide = await afterRedraw(page);
  const changed = (frame: number[], i: number) => frame.slice(i, i + 3).join() !== zero.slice(i, i + 3).join();
  let narrowCount = 0, wideCount = 0;
  for (let i = 0; i < zero.length; i += 3) {
    if (changed(narrow, i)) narrowCount++;
    if (changed(wide, i)) wideCount++;
    if (changed(wide, i) && isSeabed(zero.slice(i, i + 3))) throw new Error(`Water changed at sample ${i / 3}.`);
    if (changed(narrow, i) && !changed(wide, i)) throw new Error(`Partial reach added sand outside the full beach at sample ${i / 3}.`);
  }
  expect(narrowCount).toBeGreaterThan(25);
  expect(wideCount).toBeGreaterThan(narrowCount);
  await reach.press('Home');
  await expect(reach).toHaveValue('0');
  expect(await afterRedraw(page)).toEqual(zero);
  await reach.fill('35');
  await sandColor.fill(SIMPLE_SAND_COLOR);
  const edited = await afterRedraw(page);
  expect(edited).not.toEqual(zero);
  await expect(page).toHaveURL(/beachReach=35/);
  await expect(page).not.toHaveURL(/beach(?:Min|Max)Reach/);
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  expect(await pixels(page)).toEqual(edited);
  await summary.click();
  await expect(reach).toHaveValue('35');
  await page.screenshot({ path: testInfo.outputPath('beach-boundary.png') });
  await page.getByRole('button', { name: 'Reset beach' }).click();
  await expect(page).not.toHaveURL(/beach[A-Z]/);
  await expect(page).toHaveURL(/seaDither=60/);
  await expect(color(page)).toHaveValue('#88975d');
  await expect(reach).toHaveValue(String(DEFAULT_BEACH_SETTINGS.reach));
});

test('the five beach colors and their dither affect only the painted beach', async ({ page }, testInfo) => {
  await open(page, '?beachStyle=banded&beachReach=0&textureDither=0');
  await page.getByText('Beach material', { exact: true }).click();
  const reach = page.getByRole('slider', { name: 'Reach (%)', exact: true });
  const zeroOff = await pixels(page);
  await dither(page).check();
  const zeroOn = await afterRedraw(page);
  await reach.fill('100');
  const fullOn = await afterRedraw(page);
  await dither(page).uncheck();
  const fullOff = await afterRedraw(page);
  const differs = (a: number[], b: number[], i: number) => a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2];
  const swatches = BEACH_COLORS.slice(0, SIMPLE_SAND_INDEX).map(([, name]) => page.getByLabel(name, { exact: true }));
  // Default sand can round to the ground color at a faint edge. Mark the whole mask with a contrasting palette.
  for (const swatch of swatches) await swatch.fill('#ff00ff');
  const marked = await afterRedraw(page);
  for (const [index, swatch] of swatches.entries()) await swatch.fill(BEACH_PALETTE[index]);
  const painted = new Set<number>();
  let dithered = 0;
  for (let i = 0; i < fullOff.length; i += 3) {
    if (differs(fullOff, zeroOff, i) || differs(marked, fullOff, i)) painted.add(i);
    if (differs(fullOn, zeroOn, i) && differs(fullOff, fullOn, i)) dithered++;
  }
  expect(painted.size).toBeGreaterThan(200);
  expect(dithered).toBeGreaterThan(100);
  for (const [index, [key, name]] of BEACH_COLORS.slice(0, SIMPLE_SAND_INDEX).entries()) {
    const input = swatches[index];
    await expect(input).toHaveValue(BEACH_PALETTE[index].toLowerCase());
    await input.fill('#e641d3');
    await expect(page).toHaveURL(new RegExp(`${key}=%23E641D3`, 'i'));
    const edited = await afterRedraw(page);
    let changed = 0;
    for (let i = 0; i < edited.length; i += 3) {
      if (!differs(edited, fullOff, i)) continue;
      if (!painted.has(i)) throw new Error(`Beach color ${name} changed a pixel outside the painted beach at sample ${i / 3}.`);
      changed++;
    }
    expect(changed).toBeGreaterThan(5);
    await input.fill(BEACH_PALETTE[index]);
  }
  expect(await afterRedraw(page)).toEqual(fullOff);
  await page.screenshot({ path: testInfo.outputPath('beach-fringes-off.png') });
  await dither(page).check();
  expect(await afterRedraw(page)).toEqual(fullOn);
  await page.screenshot({ path: testInfo.outputPath('beach-fringes-on.png') });
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
});

test('the fixed shoreline compares both sands under three lighting modes without rebaking', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/textures?view=0&clouds=0&cloudReflections=0&cloudMotion=still');
  await expect(page.locator('[data-ready=true]')).toBeVisible();
  await page.getByText('Beach material', { exact: true }).click();
  const lighting = page.getByRole('combobox', { name: 'Lighting', exact: true });
  const sandStyle = page.getByRole('combobox', { name: 'Sand style', exact: true });
  const swatches = palettes(page).getByRole('list', { name: 'Beach', exact: true }).getByRole('listitem');
  await expect(lighting).toHaveValue('current');
  await expect(sandStyle).toHaveValue('simple');
  await expect(page.getByLabel('Sand color', { exact: true })).toHaveValue(SIMPLE_SAND_COLOR.toLowerCase());
  await expect(page.getByLabel('Wet sand', { exact: true })).toBeHidden();
  await expect(swatches).toHaveCount(1);
  const frames = new Map<string, number[]>();
  for (const style of ['banded', 'simple']) {
    await sandStyle.selectOption(style);
    await expect(swatches).toHaveCount(style === 'simple' ? 1 : 5);
    for (const mode of ['current', 'unlit', 'daylight']) {
      const key = `${style}-${mode}`;
      await lighting.selectOption(mode);
      frames.set(key, await afterRedraw(page));
      await page.locator('.texture-lowlands').screenshot({ path: testInfo.outputPath(`${key}.png`) });
    }
  }
  const differs = (a: number[], b: number[], i: number) => a.slice(i, i + 3).join() !== b.slice(i, i + 3).join();
  const original = frames.get('banded-current')!;
  const simple = frames.get('simple-current')!;
  const daylight = frames.get('simple-daylight')!;
  const unlit = frames.get('simple-unlit')!;
  let sandChanges = 0, lightingChanges = 0, exactSand = 0;
  const sand = groundColorRgb(SIMPLE_SAND_COLOR).join();
  for (let i = 0; i < original.length; i += 3) {
    if (differs(original, simple, i)) sandChanges++;
    if (differs(simple, daylight, i)) lightingChanges++;
    if (unlit.slice(i, i + 3).join() === sand) exactSand++;
  }
  expect(sandChanges).toBeGreaterThan(100);
  expect(lightingChanges).toBeGreaterThan(sandChanges * 2);
  expect(exactSand).toBeGreaterThan(100);
  for (const frame of frames.values()) expect(frame.slice(0, 3)).toEqual(original.slice(0, 3));
  await expect(canvas(page)).toHaveAttribute('data-terrain-bakes', '1');
  await expect(canvas(page)).toHaveAttribute('data-source-uploads', '1');
  await expect(page).toHaveURL(/textureLighting=daylight/);
  await expect(page).not.toHaveURL(/beachStyle=/);
  await page.reload();
  await expect(page.locator('[data-ready=true]')).toBeVisible();
  await expect(lighting).toHaveValue('daylight');
  expect(await pixels(page)).toEqual(daylight);
});

test('narrow layout keeps the color and keyboard rotation accessible', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await open(page);
  await color(page).focus();
  await expect(color(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dither(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Lighting', exact: true })).toBeFocused();
  await page.locator('.landform-canvas-frame').press('ArrowRight');
  await expect(page).toHaveURL(/view=1/);
  const cliffSummary = page.getByText('Cliff material', { exact: true });
  await cliffSummary.press('Enter');
  const cap = page.getByRole('slider', { name: 'Soil cap opacity (%)', exact: true });
  await cap.press('ArrowLeft');
  await expect(cap).toBeFocused();
  await expect(cap).toHaveValue('39');
  const height = page.getByRole('slider', { name: 'Darkening height', exact: true });
  await height.press('ArrowRight');
  await expect(height).toBeFocused();
  await expect(height).toHaveAttribute('aria-valuetext', '0.1 units above beach level');
  await expect(height).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const darkening = page.getByRole('slider', { name: 'Darkening opacity (%)', exact: true });
  await darkening.press('ArrowRight');
  await expect(darkening).toBeFocused();
  await expect(darkening).toHaveValue('17');
  const reach = page.getByRole('slider', { name: 'Rim reach (units)', exact: true });
  await reach.press('ArrowRight');
  await expect(reach).toBeFocused();
  await expect(reach).toHaveValue('1.25');
  await cliffSummary.press('Enter');
  const beachSummary = page.getByText('Beach material', { exact: true });
  await beachSummary.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('combobox', { name: 'Sand style', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Sand color', { exact: true })).toBeFocused();
  const beachReach = page.getByRole('slider', { name: 'Reach (%)', exact: true });
  await beachReach.press('ArrowLeft');
  await expect(beachReach).toBeFocused();
  await expect(beachReach).toHaveValue(String(DEFAULT_BEACH_SETTINGS.reach - 1));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const lastSwatch = palettes(page).getByText(SIMPLE_SAND_COLOR, { exact: true });
  await lastSwatch.scrollIntoViewIfNeeded();
  await expect(lastSwatch).toBeInViewport();
  expect(await palettes(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('texture-narrow.png'), fullPage: true });
});
