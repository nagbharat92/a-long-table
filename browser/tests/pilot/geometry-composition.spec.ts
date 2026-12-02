import { expect, test, type Page } from '@playwright/test';
import type { buildElevatedArrangement, Point } from '../../src/geometry-lab/geometry';
import type { LandmarkRegistration } from '../../src/geometry-lab/landmark-registration';
import { advancedCorrections, applyTerrainSetToAll, artworkChoice, artworkLibrary, artworkReference, artworkRemove, chooseTerrainArtwork, createTerrainSet,
  downloadGeometryReference, geometryImport, geometryPanel, geometrySnapshot, geometryTab, openAdvancedCorrections,
  shuffleTerrainSets, terrainRole, terrainRoleNames, terrainSetSelect, tintGeometryReference,
  type TerrainCompositionSnapshot } from './geometry-test-helpers';

type State = {
  terrain: ReturnType<typeof buildElevatedArrangement>;
  screen: { anchors: Point[]; scale: number };
  view: object;
  yaw: number;
  elevation: number;
  waterFaces: readonly unknown[];
  showWater: boolean;
  composition: TerrainCompositionSnapshot;
  texturing: { artworkId?: string; landmarks?: readonly Point[];
    landmarkRegistration?: LandmarkRegistration;
    coverage: { enabled: boolean; distance: number; showFilled: boolean }; deformation: { method: string; strength: number } };
};
const state = (page: Page) => geometrySnapshot<State>(page);

test('places and shuffles whole terrain sets without changing the shared scene or artwork selection', async ({ page }) => {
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
  const chooser = terrainSetSelect(page);
  const shuffle = shuffleTerrainSets(page);
  const applyAll = applyTerrainSetToAll(page);
  const roleThumbnail = (role: typeof terrainRoleNames[number]) =>
    terrainRole(page, role).locator('..').locator('img');
  await expect(chooser.locator('option:checked')).toContainText('Grass');
  const grass = await chooser.inputValue();
  expect((await state(page)).composition.sets).toMatchObject([{ id: grass, name: 'Grass', complete: false }]);
  for (const role of terrainRoleNames) {
    await expect(terrainRole(page, role)).toHaveJSProperty('tagName', 'SELECT');
    await expect(terrainRole(page, role).locator('option:checked')).toHaveText('No artwork');
  }
  await expect(applyAll).toBeDisabled();
  await geometryImport(page, 'Composition').setInputFiles([
    ...['tile-a', 'tile-b', 'tile-c'].map(name => ({ name: `${name}.png`, mimeType: 'image/png', buffer: canonical })),
    { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') },
  ]);
  const tileChoice = (name: string) => artworkChoice(page, 'Composition', `${name}.png`, 'Ready');
  const broken = artworkChoice(page, 'Composition', 'broken.png', 'Needs review');
  await expect(tileChoice('tile-a')).toHaveAttribute('aria-pressed', 'true');
  await expect(broken).toBeVisible();
  for (const mode of ['Composition', 'Texturing'] as const) {
    await tab(mode).click();
    const panel = geometryPanel(page, mode);
    await expect(artworkLibrary(page, mode).getByRole('listitem')).toHaveCount(4);
    await expect(artworkChoice(page, mode, 'tile-a.png', 'Ready')).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByText('Artwork actions', { exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Open in Texturing', exact: true, includeHidden: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Shuffle artwork', exact: true, includeHidden: true })).toHaveCount(0);
    if (mode === 'Composition') await expect(applyAll).toBeDisabled();
    else await expect(panel.getByRole('button', { name: 'Apply to all', exact: true, includeHidden: true })).toHaveCount(0);
  }
  await tab('Composition').click();
  const { entries } = (await state(page)).composition;
  const id = (name: string) => entries.find(entry => entry.name === `${name}.png`)!.id;
  const [a, b, c] = ['tile-a', 'tile-b', 'tile-c'].map(id);
  for (const role of terrainRoleNames) {
    await expect(terrainRole(page, role).getByRole('option', { name: 'tile-a.png', exact: true })).toHaveAttribute('value', a);
    await expect(terrainRole(page, role).locator('option:checked')).toHaveText('No artwork');
    await expect(roleThumbnail(role)).toBeHidden();
    await expect(roleThumbnail(role)).not.toHaveAttribute('src');
  }
  await broken.click();
  await clickTile(0);
  expect(await assign()).toEqual({});
  await chooseTerrainArtwork(page, { Top: 'tile-a.png', Middle: 'tile-c.png', Bottom: 'tile-c.png' });
  const expectThumbnail = async (role: typeof terrainRoleNames[number], artwork: string) => {
    const url = await tileChoice(artwork).locator('img').getAttribute('src');
    expect(url).toBeTruthy();
    await expect(roleThumbnail(role)).toHaveAttribute('src', url!);
    await expect(roleThumbnail(role)).toBeVisible();
  };
  await expectThumbnail('Top', 'tile-a');
  await expectThumbnail('Middle', 'tile-c');
  await expectThumbnail('Bottom', 'tile-c');
  expect((await state(page)).composition.sets.find(set => set.id === grass)).toEqual({
    id: grass, name: 'Grass', roles: { top: a, middle: c, bottom: c }, complete: true,
  });
  await expect(applyAll).toBeEnabled();
  await applyAll.click();
  expect(await assign()).toEqual({ '0,0': grass });
  await arrangement.selectOption('pair');
  expect(await assign()).toEqual({ '0,0': grass, '1,0': grass });
  await expect(applyAll).toBeEnabled();
  await applyAll.click();
  expect(await assign()).toEqual({ '0,0': grass, '1,0': grass });
  await expect(geometryPanel(page, 'Composition').getByText('Applied Grass to all tiles.', { exact: true })).toBeVisible();
  expect((await state(page)).composition.selected).toBe(id('broken'));
  const other = await createTerrainSet(page, 'Stone', { Top: 'tile-b.png', Middle: 'tile-c.png', Bottom: 'tile-a.png' });
  expect(other).not.toBe(grass);
  await expectThumbnail('Top', 'tile-b');
  await expectThumbnail('Bottom', 'tile-a');
  await clickTile(1);
  expect(await assign()).toEqual({ '0,0': grass, '1,0': other });
  await expect(page.getByRole('slider', { name: 'Selected tile elevation' })).toBeHidden();

  await arrangement.selectOption('junction');
  const junction = { '0,0': grass, '1,0': other, '1,1': other, '0,1': other };
  expect(await assign()).toEqual(junction);
  const partial = await createTerrainSet(page, 'Only top', { Top: 'tile-c.png' });
  await arrangement.selectOption('cluster');
  expect(await assign()).toEqual(junction);
  await arrangement.selectOption('pair');
  expect((await state(page)).composition.layerAssignments).toEqual({ '0,0': { 0: a }, '1,0': { 0: b } });
  await arrangement.selectOption('cluster');
  expect(await assign()).toEqual({ '0,0': grass, '1,0': other });
  const previous = await state(page);
  await shuffle.click();
  const shuffled = await state(page);
  expect(shuffled.composition.assignments).not.toEqual(previous.composition.assignments);
  expect(shuffled.composition.selectedSet).toBe(partial);
  expect(Object.keys(shuffled.composition.assignments)).toHaveLength(9);
  for (const set of Object.values(shuffled.composition.assignments)) expect([grass, other]).toContain(set);
  expect(shuffled.composition.layerAssignments).toEqual(Object.fromEntries(
    Object.entries(shuffled.composition.assignments).map(([id, set]) => [id, { 0: set === grass ? a : b }]),
  ));
  expect(shuffled.terrain).toEqual(previous.terrain);
  expect([shuffled.view, shuffled.yaw, shuffled.elevation]).toEqual([previous.view, previous.yaw, previous.elevation]);
  await arrangement.selectOption('pair');
  expect(await assign()).toEqual({ '0,0': shuffled.composition.assignments['0,0'], '1,0': shuffled.composition.assignments['1,0'] });

  await tileChoice('tile-c').click();
  const removeB = artworkRemove(page, 'Composition', 'tile-b.png');
  await expect(tileChoice('tile-b')).toHaveAttribute('aria-pressed', 'false');
  await expect(removeB).toHaveCSS('opacity', '0');
  await tileChoice('tile-b').hover();
  await expect(removeB).toHaveCSS('opacity', '1');
  await arrangement.hover();
  await expect(removeB).toHaveCSS('opacity', '0');
  await tileChoice('tile-b').focus();
  await page.keyboard.press('Tab');
  await expect(removeB).toBeFocused();
  await expect(removeB).toHaveCSS('opacity', '1');
  await removeB.press('Enter');
  await expect(removeB).toHaveCount(0);
  await expect(tileChoice('tile-b')).toHaveCount(0);
  await expect(tileChoice('tile-c')).toHaveAttribute('aria-pressed', 'true');
  expect((await state(page)).composition.selected).toBe(c);
  await chooser.selectOption(other);
  await expect(terrainRole(page, 'Top').locator('option:checked')).toHaveText('No artwork');
  expect((await state(page)).composition.sets.find(set => set.id === other)?.complete).toBe(false);
  expect(Object.values((await state(page)).composition.layerAssignments).flatMap(Object.values)).not.toContain(b);
  await tab('Texturing').click();
  await expect(artworkChoice(page, 'Texturing', 'tile-c.png', 'Ready')).toHaveAttribute('aria-pressed', 'true');
  await tab('Composition').click();

  const fittedScale = (await state(page)).screen.scale;
  await button('Zoom out').click();
  expect((await state(page)).screen.scale).toBeLessThan(fittedScale);
  await geometryImport(page, 'Composition').setInputFiles({ name: 'shared-edit.png', mimeType: 'image/png', buffer: tinted });
  const sharedEdit = tileChoice('shared-edit');
  await sharedEdit.click();
  const selectedArtwork = (await state(page)).composition.selected!;
  const editedSet = await createTerrainSet(page, 'Shared edit', { Top: 'shared-edit.png' });
  await clickTile(0);
  await clickTile(1);
  const assigned = await assign();
  expect(assigned).toEqual({ '0,0': editedSet, '1,0': editedSet });
  expect((await state(page)).composition.layerAssignments).toEqual({
    '0,0': { 0: selectedArtwork }, '1,0': { 0: selectedArtwork },
  });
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
  await tab('Texturing').click();
  await expect(tab('Texturing')).toHaveAttribute('aria-selected', 'true');
  await expect(artworkChoice(page, 'Texturing', 'shared-edit.png', 'Ready')).toHaveAttribute('aria-pressed', 'true');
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
  await clickTile(0);
  await page.getByRole('slider', { name: 'Selected tile elevation' }).press('ArrowLeft');
  const wet = await state(page);
  expect(wet.waterFaces).toHaveLength(1);
  await tab('Composition').click();
  expect((await state(page)).terrain).toEqual(wet.terrain);
  expect((await state(page)).waterFaces).toEqual(wet.waterFaces);
  expect(await assign()).toEqual(assigned);
  await artworkRemove(page, 'Composition', 'shared-edit.png').press('Enter');
  await expect(terrainRole(page, 'Top').locator('option:checked')).toHaveText('No artwork');
  expect(Object.values((await state(page)).composition.layerAssignments).flatMap(Object.values)).not.toContain(selectedArtwork);
  await tab('Geometry').click();
  await button('Regular hex').click();
  await tab('Composition').click();
  await chooser.selectOption(grass);
  await expect(tileChoice('tile-a')).toHaveAccessibleDescription(/not compatible with the current tile shape/i);
  await expect(applyAll).toBeDisabled();
  await arrangement.selectOption('junction');
  await clickTile(0);
  expect(await assign()).toEqual({});
});

test('prefills only the authored Grass roles from the exact import filenames', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  await page.getByRole('img', { name: 'Reference geometry', exact: true })
    .click({ position: (await state(page)).screen.anchors[0] });
  await geometryTab(page, 'Texturing').click();
  const png = await downloadGeometryReference(page);
  await geometryTab(page, 'Composition').click();
  const top = 'Isometric Pixel Art Grass Terrain Block.png';
  const middle = 'Exposed Earth Pixel Cube.png';
  const nearMiss = 'Exposed Earth Pixel Cube-copy.png';
  const importPngs = (...names: string[]) => geometryImport(page, 'Composition').setInputFiles(
    names.map(name => ({ name, buffer: png, mimeType: 'image/png' })),
  );
  await importPngs(nearMiss);
  await expect(artworkChoice(page, 'Composition', nearMiss, 'Ready')).toBeVisible();
  for (const role of terrainRoleNames) {
    await expect(terrainRole(page, role).locator('option:checked')).toHaveText('No artwork');
  }
  await importPngs(top, middle);
  await expect(terrainRole(page, 'Top').locator('option:checked')).toHaveText(top);
  await expect(terrainRole(page, 'Middle').locator('option:checked')).toHaveText(middle);
  await expect(terrainRole(page, 'Bottom').locator('option:checked')).toHaveText('No artwork');
  const { composition } = await state(page);
  const id = (name: string) => composition.entries.find(entry => entry.name === name)!.id;
  expect(composition.sets).toEqual([{
    id: composition.selectedSet, name: 'Grass', roles: { top: id(top), middle: id(middle) }, complete: false,
  }]);
  expect(composition.assignments).toEqual({});
  expect(composition.layerAssignments).toEqual({});
  await expect(applyTerrainSetToAll(page)).toBeDisabled();
});

test('prepares a multi-file import once for both modes and restores artwork and set definitions, not the scene', async ({ page }) => {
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
  const translucent = await tintGeometryReference(page, png, 'transparent', .5);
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
    { name: 'translucent.png', mimeType: 'image/png', buffer: translucent },
    { name: 'rejected.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') },
  ]);
  for (const mode of ['Texturing', 'Composition'] as const) {
    await tab(mode).click();
    await expect(artworkChoice(page, mode, 'embedded.png', 'Preparing')).toHaveAttribute('aria-pressed', 'true');
  }
  await page.evaluate(() => document.dispatchEvent(new Event('release-geometry-test-decode')));
  for (const mode of ['Composition', 'Texturing'] as const) {
    await tab(mode).click();
    await expect(artworkLibrary(page, mode).getByRole('listitem')).toHaveCount(3);
    await expect(artworkChoice(page, mode, 'embedded.png', 'Ready')).toHaveAttribute('aria-pressed', 'true');
    await expect(artworkChoice(page, mode, 'translucent.png', 'Needs review')).toBeVisible();
    await expect(artworkChoice(page, mode, 'rejected.png', 'Needs review')).toBeVisible();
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
  await artworkChoice(page, 'Texturing', 'translucent.png', 'Needs review').click();
  expect(await artworkReference(page)).toMatchObject({ topology: 'square', referenceExtrusion: 2.5 });
  await tab('Composition').click();
  await expect(artworkChoice(page, 'Composition', 'translucent.png', 'Needs review')).toHaveAttribute('aria-pressed', 'true');
  await artworkChoice(page, 'Composition', 'embedded.png', 'Ready').click();
  const setId = await createTerrainSet(page, 'Embedded terrain', { Top: 'embedded.png' });
  await place();
  expect((await state(page)).composition).toMatchObject({
    assignments: { '0,0': setId }, layerAssignments: { '0,0': { 0: edited.artworkId } },
  });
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
  await expect(artworkChoice(page, 'Composition', 'rejected.png', 'Needs review')).toBeVisible();
  await expect(artworkChoice(page, 'Composition', 'translucent.png', 'Needs review')).toBeVisible();
  await expect(terrainSetSelect(page)).toHaveValue(setId);
  await expect(terrainRole(page, 'Top')).toHaveValue(edited.artworkId!);
  await artworkChoice(page, 'Composition', 'embedded.png', 'Ready').click();
  await tab('Texturing').click();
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
  await artworkChoice(page, 'Texturing', 'embedded.png', 'Ready').hover();
  await artworkRemove(page, 'Texturing', 'embedded.png').click();
  await tab('Composition').click();
  await expect(artworkChoice(page, 'Composition', 'embedded.png', 'Ready')).toHaveCount(0);
  await page.reload();
  await tab('Texturing').click();
  await expect(artworkChoice(page, 'Texturing', 'translucent.png', 'Needs review')).toBeVisible();
  await expect(artworkChoice(page, 'Texturing', 'embedded.png', 'Ready')).toHaveCount(0);
});

test.describe('artwork library on touch', () => {
  test.use({ hasTouch: true });

  test('shows the row remove button without hover or focus', async ({ page }) => {
    await page.goto('./#/geometry-lab');
    await geometryTab(page, 'Composition').tap();
    const name = 'broken.png';
    await geometryImport(page, 'Composition').setInputFiles({
      name, mimeType: 'image/png', buffer: Buffer.from('not a PNG'),
    });
    const choice = artworkChoice(page, 'Composition', name, 'Needs review');
    const remove = artworkRemove(page, 'Composition', name);
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await expect(choice).not.toBeFocused();
    await expect(remove).not.toBeFocused();
    await expect(remove).toHaveCSS('opacity', '1');
    await remove.tap();
    await expect(choice).toHaveCount(0);
    await expect(geometryPanel(page, 'Composition').getByText('No artwork imported.', { exact: true })).toBeVisible();
  });
});
