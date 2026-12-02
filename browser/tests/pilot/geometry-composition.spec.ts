import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { buildElevatedArrangement, Point } from '../../src/geometry-lab/geometry';
import type { LandmarkRegistration } from '../../src/geometry-lab/landmark-registration';
import { advancedCorrections, artworkOption, artworkReference, downloadGeometryReference, geometryDisclosure, geometryImport,
  geometryPanel, geometrySnapshot, geometryTab, openAdvancedCorrections, openArtworkActions, openGeometryDisclosure,
  tintGeometryReference } from './geometry-test-helpers';

type State = {
  terrain: ReturnType<typeof buildElevatedArrangement>;
  screen: { anchors: Point[]; scale: number };
  view: object;
  yaw: number;
  elevation: number;
  waterFaces: readonly unknown[];
  showWater: boolean;
  composition: { assignments: Record<string, string>; layerAssignments: Record<string, Record<number, string>>; selected?: string;
    entries: { id: string; name: string; status: string }[] };
  texturing: { artworkId?: string; landmarks?: readonly Point[];
    landmarkRegistration?: LandmarkRegistration;
    coverage: { enabled: boolean; distance: number; showFilled: boolean }; deformation: { method: string; strength: number } };
};
const state = (page: Page) => geometrySnapshot<State>(page);

test('shares stable artwork instances and terrain across the three Geometry Lab modes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const arrangement = page.getByRole('combobox', { name: 'Arrangement' });
  const canvas = page.getByRole('img', { name: 'Reference geometry' });
  const guides = page.getByRole('checkbox', { name: 'Show geometry guides' });
  const clickTile = async (index: number) => canvas.click({ position: (await state(page)).screen.anchors[index] });
  const assign = async () => (await state(page)).composition.assignments;
  await expect(guides).not.toBeChecked();
  await clickTile(0);
  await tab('Texturing').click();
  const canonical = await downloadGeometryReference(page);
  const tinted = await tintGeometryReference(page, canonical);
  await tab('Composition').click();
  await expect(page.getByText('Select an artwork, then click a tile to apply it.')).toBeVisible();
  await expect(geometryPanel(page, 'Composition').getByText('Artwork actions', { exact: true })).toBeHidden();
  await geometryImport(page, 'Composition').setInputFiles([
    ...['tile-a', 'tile-b', 'tile-c'].map(name => ({ name: `${name}.png`, mimeType: 'image/png', buffer: canonical })),
    { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') },
  ]);
  const tileOption = (name: string) => artworkOption(page, 'Composition', `${name}.png`, 'Ready');
  await expect(tileOption('tile-a')).toHaveAttribute('aria-selected', 'true');
  for (const mode of ['Composition', 'Texturing'] as const) {
    await tab(mode).click();
    const actions = geometryDisclosure(page, mode, 'Artwork actions');
    await expect(actions.locator('summary')).toBeVisible();
    await expect(actions).toHaveJSProperty('open', false);
    const names = mode === 'Composition'
      ? ['Open in Texturing', 'Remove selected artwork', 'Shuffle artwork'] : ['Remove selected artwork'];
    for (const name of names) {
      const action = actions.getByRole('button', { name, exact: true, includeHidden: true });
      await expect(action).toHaveCount(1);
      await expect(action).toBeHidden();
    }
  }
  await tab('Composition').click();
  await openArtworkActions(page);
  await artworkOption(page, 'Composition', 'broken.png', 'Needs review').click();
  await expect(button('Open in Texturing')).toBeDisabled();
  await clickTile(0);
  expect(await assign()).toEqual({});
  await tileOption('tile-a').click();
  await clickTile(0);
  const first = await assign();
  await arrangement.selectOption('pair');
  expect(await assign()).toEqual(first);
  await clickTile(1);
  expect(new Set(Object.values(await assign())).size).toBe(1);
  await tileOption('tile-b').click();
  await clickTile(1);
  expect(new Set(Object.values(await assign())).size).toBe(2);
  await expect(page.getByRole('slider', { name: 'Selected tile elevation' })).toBeHidden();
  await arrangement.selectOption('junction');
  expect((await state(page)).terrain.cells).toHaveLength(4);
  await arrangement.selectOption('cluster');
  expect((await state(page)).terrain.cells).toHaveLength(9);
  await guides.uncheck();
  await button('Shuffle artwork').click();
  expect(Object.keys(await assign())).toHaveLength(9);
  const previous = await state(page);
  await button('Shuffle artwork').click();
  expect(await assign()).not.toEqual(previous.composition.assignments);
  const shuffled = await state(page);
  expect(shuffled.composition.layerAssignments).toEqual(Object.fromEntries(
    Object.entries(shuffled.composition.assignments).map(([id, artwork]) => [id, { 0: artwork }]),
  ));
  expect(shuffled.terrain).toEqual(previous.terrain);
  expect([shuffled.view, shuffled.yaw, shuffled.elevation]).toEqual([previous.view, previous.yaw, previous.elevation]);
  await arrangement.selectOption('pair');
  const fittedScale = (await state(page)).screen.scale;
  await button('Zoom out').click();
  expect((await state(page)).screen.scale).toBeLessThan(fittedScale);
  await geometryImport(page, 'Composition').setInputFiles({ name: 'shared-edit.png', mimeType: 'image/png', buffer: tinted });
  await tileOption('shared-edit').click();
  const selectedArtwork = (await state(page)).composition.selected!;
  await clickTile(0);
  await clickTile(1);
  const assigned = await assign();
  expect(Object.values(assigned).filter(id => id === selectedArtwork)).toHaveLength(2);
  await canvas.hover({ position: { x: 1, y: 1 } });
  const samples = async () => canvas.evaluate((el: HTMLCanvasElement, [a, b]) => {
    const ctx = el.getContext('2d')!;
    const density = el.width / el.clientWidth;
    return [a, b].map(({ x, y }) => {
      const { data } = ctx.getImageData(Math.round(x * density - 30), Math.round(y * density - 30), 60, 60);
      return [...data];
    });
  }, (await state(page)).screen.anchors.slice(0, 2));
  const before = await samples();
  await button('Open in Texturing').click();
  await expect(tab('Texturing')).toHaveAttribute('aria-selected', 'true');
  await openAdvancedCorrections(page);
  const strength = page.getByRole('slider', { name: 'Deformation strength', exact: true });
  await expect(strength).toHaveValue('100');
  await button('Existing projection').click();
  await button('Registered').click();
  await page.getByRole('slider', { name: 'Horizontal offset', exact: true }).press('End');
  await tab('Composition').click();
  expect(await assign()).toEqual(assigned);
  const adjusted = await samples();
  expect(adjusted[0]).not.toEqual(before[0]);
  expect(adjusted[1]).not.toEqual(before[1]);
  await tab('Geometry').click();
  await expect(arrangement).toHaveValue('pair');
  await openGeometryDisclosure(page, 'Elevation');
  await clickTile(0);
  await page.getByRole('slider', { name: 'Selected tile elevation' }).press('ArrowLeft');
  const wet = await state(page);
  expect(wet.waterFaces).toHaveLength(1);
  await tab('Composition').click();
  expect((await state(page)).terrain).toEqual(wet.terrain);
  expect((await state(page)).waterFaces).toEqual(wet.waterFaces);
  expect(await assign()).toEqual(assigned);
  await button('Remove selected artwork').click();
  expect(Object.values(await assign())).not.toContain(selectedArtwork);
  await tab('Geometry').click();
  await button('Regular hex').click();
  await tab('Composition').click();
  await expect(tileOption('tile-a')).toHaveAccessibleDescription(/not compatible with the current tile shape/i);
  await expect(button('Shuffle artwork')).toBeDisabled();
  await clickTile(0);
  expect(await assign()).toEqual({});
});

test('prepares a multi-file import once for both modes and restores artwork, not the scene', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  const tab = (name: string) => geometryTab(page, name);
  const canvas = page.getByRole('img', { name: 'Reference geometry', exact: true });
  const place = async () => canvas.click({ position: (await state(page)).screen.anchors[0] });
  const blockHeight = page.getByRole('slider', { name: 'Block Height', exact: true });
  const url = page.url();
  await expect(canvas).toBeVisible();
  const initial = await state(page);
  await place();
  await tab('Texturing').click();
  const advanced = advancedCorrections(page);
  const mesh = advanced.getByRole('button', { name: 'Continuous mesh', exact: true });
  await expect(advanced).toHaveJSProperty('open', false);
  await expect(mesh).toBeHidden();
  const png = await downloadGeometryReference(page);
  await advanced.getByText('Advanced corrections', { exact: true }).click();
  await tab('Geometry').click();
  await blockHeight.press('ArrowRight');
  await expect(blockHeight).toHaveValue('1.25');
  await tab('Texturing').click();

  // Hold just the first file's decode so both panels can show the transient status without a timing race.
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    let release!: () => void;
    const paused = new Promise<void>(resolve => { release = resolve; });
    document.addEventListener('release-geometry-test-decode', release, { once: true });
    window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
      window.createImageBitmap = decode;
      await paused;
      return decode(...args);
    }) as typeof createImageBitmap;
  });
  await geometryImport(page, 'Texturing').setInputFiles([
    { name: 'embedded.png', mimeType: 'image/png', buffer: png },
    { name: 'grass-01.png', mimeType: 'image/png',
      buffer: await readFile(new URL('../../src/world-art-lab/grass/grass-01.png', import.meta.url)) },
    { name: 'rejected.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') },
  ]);
  for (const mode of ['Texturing', 'Composition'] as const) {
    await tab(mode).click();
    await expect(artworkOption(page, mode, 'embedded.png', 'Preparing')).toHaveAttribute('aria-selected', 'true');
  }
  await page.evaluate(() => document.dispatchEvent(new Event('release-geometry-test-decode')));
  for (const mode of ['Composition', 'Texturing'] as const) {
    await tab(mode).click();
    await expect(geometryPanel(page, mode).getByRole('listbox', { name: 'Artwork library' }).getByRole('option')).toHaveCount(3);
    await expect(artworkOption(page, mode, 'embedded.png', 'Ready')).toHaveAttribute('aria-selected', 'true');
    await expect(artworkOption(page, mode, 'grass-01.png', 'Needs review')).toBeVisible();
    await expect(artworkOption(page, mode, 'rejected.png', 'Needs review')).toBeVisible();
  }
  await openAdvancedCorrections(page);
  await expect(mesh).toHaveAttribute('aria-pressed', 'true');
  const strength = advanced.getByRole('slider', { name: 'Deformation strength', exact: true });
  const padding = advanced.getByRole('slider', { name: 'Padding distance', exact: true });
  await expect(strength).toHaveValue('100');
  await expect(padding).toHaveValue('12');
  const before = (await state(page)).texturing;
  expect(await artworkReference(page)).toMatchObject({ topology: 'square', referenceExtrusion: 2.5 });
  expect(before.landmarks).toHaveLength(7);
  const correction = (name: string) => advanced.getByRole('button', { name, exact: true });
  const done = page.getByRole('button', { name: 'Done', exact: true });
  await correction('Edit landmarks').click();
  await page.getByRole('button', { name: 'Top back', exact: true }).press('ArrowDown');
  await done.click();
  expect((await state(page)).texturing.landmarks).not.toEqual(before.landmarks);
  expect((await state(page)).texturing.landmarkRegistration).toEqual(before.landmarkRegistration);
  await advanced.getByText('Landmark registration', { exact: true }).click();
  await correction('Register artwork landmarks').click();
  await page.getByRole('button', { name: /^Top corner/ }).first().press('ArrowDown');
  await page.getByRole('button', { name: 'Add transition points', exact: true }).click();
  const originalImage = page.getByRole('img', { name: /^Original PNG/ });
  const box = (await originalImage.boundingBox())!;
  await page.mouse.click(box.x + box.width * .42, box.y + box.height * .64);
  await done.click();
  await strength.press('ArrowLeft');
  await padding.press('ArrowLeft');
  const edited = (await state(page)).texturing;
  expect(edited.deformation.strength).toBe(.99);
  expect(edited.coverage.distance).toBe(11);
  expect(edited.landmarkRegistration?.structural).not.toEqual(before.landmarkRegistration?.structural);
  expect(edited.landmarkRegistration?.material).toHaveLength(1);
  const preview = page.getByRole('img', { name: 'Original artwork preview', exact: true });
  const sourceHash = () => preview.evaluate(async (image: HTMLImageElement) => {
    const bytes = await (await fetch(image.src)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))];
  });
  const original = await sourceHash();
  await artworkOption(page, 'Texturing', 'grass-01.png', 'Needs review').click();
  expect(await artworkReference(page)).toMatchObject({ topology: 'square', referenceExtrusion: 2.5 });
  await tab('Composition').click();
  await expect(artworkOption(page, 'Composition', 'grass-01.png', 'Needs review')).toHaveAttribute('aria-selected', 'true');
  await artworkOption(page, 'Composition', 'embedded.png', 'Ready').click();
  await place();
  expect(Object.values((await state(page)).composition.assignments)).toEqual([edited.artworkId]);
  await page.getByRole('combobox', { name: 'Arrangement', exact: true }).selectOption('pair');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page).toHaveURL(url);

  await page.reload();
  await expect(tab('Geometry')).toHaveAttribute('aria-selected', 'true');
  await expect(blockHeight).toHaveValue('1');
  expect((await state(page)).terrain).toEqual(initial.terrain);
  expect((await state(page)).view).toEqual(initial.view);
  expect((await state(page)).composition.assignments).toEqual({});
  await tab('Composition').click();
  await expect(artworkOption(page, 'Composition', 'rejected.png', 'Needs review')).toBeVisible();
  await expect(artworkOption(page, 'Composition', 'grass-01.png', 'Needs review')).toBeVisible();
  await artworkOption(page, 'Composition', 'embedded.png', 'Ready').click();
  await openArtworkActions(page);
  await page.getByRole('button', { name: 'Open in Texturing', exact: true }).click();
  await expect(advanced).toHaveJSProperty('open', false);
  expect((await state(page)).texturing).toEqual(edited);
  expect(await sourceHash()).toEqual(original);
  await openAdvancedCorrections(page);
  const [manualPrompt] = await Promise.all([
    page.waitForEvent('dialog').then(async prompt => { await prompt.dismiss(); return prompt.message(); }),
    correction('Auto-detect landmarks').click(),
  ]);
  expect(manualPrompt).toContain('Replace the manually edited landmarks');
  expect((await state(page)).texturing.landmarks).toEqual(edited.landmarks);
  await openArtworkActions(page, 'Texturing');
  await page.getByRole('button', { name: 'Remove selected artwork', exact: true }).click();
  await tab('Composition').click();
  await expect(artworkOption(page, 'Composition', 'embedded.png', 'Ready')).toHaveCount(0);
  await page.reload();
  await tab('Texturing').click();
  await expect(artworkOption(page, 'Texturing', 'grass-01.png', 'Needs review')).toBeVisible();
  await expect(artworkOption(page, 'Texturing', 'embedded.png', 'Ready')).toHaveCount(0);
});
