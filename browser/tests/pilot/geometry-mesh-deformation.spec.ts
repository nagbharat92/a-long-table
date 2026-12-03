import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { applyTerrainSetToAll, artworkChoice, artworkRemove, chooseTerrainArtwork, downloadGeometryReference, geometryImport, geometryPanel,
  geometrySnapshot, openAdvancedCorrections, openGeometryDisclosure, terrainRole, tintGeometryReference,
  waitForFullGeometry } from './geometry-test-helpers';

type LabState = {
  screen: { anchors: { x: number; y: number }[] };
  terrain: object;
  reframing: boolean;
  selectedTile?: string;
  composition: { assignments: Record<string, string>; selectedSet: string; selected?: string };
  texturing: { landmarkRegistration: object; deformation: { method: string; strength: number } };
};
const snapshot = (page: Page) => geometrySnapshot<LabState>(page);
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const canvas = (page: Page) => page.getByRole('img', { name: 'Reference geometry', exact: true });
const frame = async (page: Page) => {
  await expect.poll(async () => (await snapshot(page)).reframing).toBe(false);
  await canvas(page).hover({ position: { x: 2, y: 2 } });
  await waitForFullGeometry(page);
  const png = await canvas(page).evaluate(node => (node as HTMLCanvasElement).toDataURL());
  return createHash('sha256').update(png).digest('hex');
};
const place = async (page: Page, index: number) => canvas(page).click({ position: (await snapshot(page)).screen.anchors[index] });

async function importCanonical(page: Page, mode: 'Texturing' | 'Composition') {
  await place(page, 0);
  await tab(page, 'Texturing').click();
  const png = await tintGeometryReference(page, await downloadGeometryReference(page));
  if (mode === 'Composition') await tab(page, mode).click();
  await geometryImport(page, mode).setInputFiles({ name: 'canonical.png', mimeType: 'image/png', buffer: png });
  await expect(artworkChoice(page, mode, 'canonical.png', 'Ready')).toHaveAttribute('aria-pressed', 'true');
  if (mode === 'Composition') await chooseTerrainArtwork(page, { Top: 'canonical.png', Middle: 'canonical.png', Bottom: 'canonical.png' });
}

async function nudgeStructuralLandmark(page: Page) {
  await openAdvancedCorrections(page);
  await page.getByText('Landmark registration', { exact: true }).click();
  await button(page, 'Register artwork landmarks').click();
  await page.getByRole('button', { name: /^Top corner/ }).first().press('Shift+ArrowDown');
  await button(page, 'Done').click();
}

test('paints the added tile with the prepared mesh as soon as Composition changes from Single to Pair', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  await importCanonical(page, 'Composition');
  const arrangement = page.getByRole('combobox', { name: 'Arrangement', exact: true });

  await place(page, 0);
  const { selectedSet } = (await snapshot(page)).composition;
  expect(selectedSet).toBeTruthy();
  await arrangement.selectOption('pair');
  const pair = { '0,0': selectedSet, '1,0': selectedSet };
  expect((await snapshot(page)).composition.assignments).toEqual(pair);
  const painted = await frame(page);
  await arrangement.selectOption('single');
  expect((await snapshot(page)).composition.assignments).toEqual({ '0,0': selectedSet });
  await arrangement.selectOption('pair');
  expect((await snapshot(page)).composition.assignments).toEqual(pair);
  expect(await frame(page)).toBe(painted);
  await expect(geometryPanel(page, 'Composition').getByRole('button', { name: 'Existing projection', exact: true })).toHaveCount(0);

  await tab(page, 'Texturing').click();
  await nudgeStructuralLandmark(page);
  await expect(button(page, 'Continuous mesh')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox', { name: 'Edge padding', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Show geometry guides', exact: true }).uncheck();
  await tab(page, 'Composition').click();
  const edited = await frame(page);
  await tab(page, 'Texturing').click();
  await button(page, 'Existing projection').click();
  await tab(page, 'Composition').click();
  expect(await frame(page)).not.toBe(edited);
  expect((await snapshot(page)).composition.assignments).toEqual(pair);
});

async function canvasBytes(page: Page) {
  await canvas(page).hover({ position: { x: 2, y: 2 } });
  await waitForFullGeometry(page);
  return Buffer.from(await canvas(page).evaluate((surface: HTMLCanvasElement) => {
    const copy = document.createElement('canvas');
    copy.width = surface.width;
    copy.height = surface.height;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(surface, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let bytes = '';
    for (let i = 0; i < data.length; i += 65536) bytes += String.fromCharCode(...data.subarray(i, i + 65536));
    return btoa(bytes);
  }), 'base64');
}

function expectSamePaint(actual: Buffer, expected: Buffer, selection = false) {
  let gold = 0;
  let changed = 0;
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < actual.length; i += 4) {
    if (actual.readUInt32LE(i) === expected.readUInt32LE(i)) continue;
    if (selection && actual.readUInt32LE(i) === 0xff7ad0f5) gold++;
    else changed++;
  }
  expect(changed).toBe(0);
  if (selection) expect(gold).toBeGreaterThan(0);
}

test('keeps assigned mesh paint pixel-identical across artwork modes after Clay review', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  await importCanonical(page, 'Composition');
  await tab(page, 'Texturing').click();
  await nudgeStructuralLandmark(page);
  await expect(button(page, 'Continuous mesh')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('slider', { name: 'Deformation strength', exact: true })).toHaveValue('100');
  await page.getByRole('checkbox', { name: 'Edge padding', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Show geometry guides', exact: true }).uncheck();

  const widths = ['Bottom bevel width', 'Vertical bevel width'].map(name =>
    page.getByRole('slider', { name, exact: true }));
  for (const [layout, count] of [['pair', 2], ['cluster', 9]] as const) {
    await tab(page, 'Geometry').click();
    await openGeometryDisclosure(page, 'Bevel');
    for (const width of widths) await width.press('Home');
    await tab(page, 'Composition').click();
    await page.getByRole('combobox', { name: 'Arrangement', exact: true }).selectOption(layout);
    for (let i = 0; i < count; i++) await place(page, i);
    const expected = await canvasBytes(page);
    const assigned = (await snapshot(page)).composition.assignments;
    expect(Object.keys(assigned)).toHaveLength(count);
    await tab(page, 'Texturing').click();
    await place(page, 0);
    expect((await snapshot(page)).selectedTile).toBeDefined();
    expectSamePaint(await canvasBytes(page), expected, true);
    await canvas(page).click({ position: { x: 2, y: 2 } });
    expect((await snapshot(page)).selectedTile).toBeUndefined();
    expectSamePaint(await canvasBytes(page), expected);
    await tab(page, 'Geometry').click();
    expect(await canvasBytes(page)).not.toEqual(expected);
    for (const width of widths) await width.press('End');
    await place(page, 1);
    expect((await snapshot(page)).selectedTile).toBeDefined();
    await tab(page, 'Composition').click();
    const beveled = await canvasBytes(page);
    expect(beveled).not.toEqual(expected);
    await tab(page, 'Texturing').click();
    expectSamePaint(await canvasBytes(page), beveled, true);
    await tab(page, 'Geometry').click();
    for (const width of widths) await width.press('Home');
    await tab(page, 'Composition').click();
    expectSamePaint(await canvasBytes(page), expected);
    expect((await snapshot(page)).composition.assignments).toEqual(assigned);
  }
});

test('keeps the selected library mesh visible after deselecting its editing target', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  await importCanonical(page, 'Texturing');
  await nudgeStructuralLandmark(page);
  await expect(button(page, 'Continuous mesh')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('checkbox', { name: 'Edge padding', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Show geometry guides', exact: true }).uncheck();
  const selected = await canvasBytes(page);
  await canvas(page).click({ position: { x: 2, y: 2 } });
  expect((await snapshot(page)).selectedTile).toBeUndefined();
  const deselected = await canvasBytes(page);
  expectSamePaint(selected, deselected, true);
  await tab(page, 'Composition').click();
  expect(await canvasBytes(page)).not.toEqual(deselected);
  await chooseTerrainArtwork(page, { Top: 'canonical.png' });
  expectSamePaint(await canvasBytes(page), deselected);
  await page.getByRole('combobox', { name: 'Arrangement', exact: true }).selectOption('pair');
  expect((await snapshot(page)).composition.assignments['0,0']).toBeUndefined();
  const pair = await canvasBytes(page);
  await tab(page, 'Texturing').click();
  expectSamePaint(await canvasBytes(page), pair);
  await button(page, 'Existing projection').click();
  expect(await canvasBytes(page)).not.toEqual(pair);
  await button(page, 'Continuous mesh').click();
  expectSamePaint(await canvasBytes(page), pair);
  await tab(page, 'Geometry').click();
  expect(await canvasBytes(page)).not.toEqual(pair);
  await tab(page, 'Texturing').click();
  expectSamePaint(await canvasBytes(page), pair);
  await artworkRemove(page, 'Texturing', 'canonical.png').press('Enter');
  await expect(button(page, 'Continuous mesh')).toBeDisabled();
  await tab(page, 'Composition').click();
  expect(await canvasBytes(page)).not.toEqual(pair);
});

test('keeps traced mesh paint at different camera angles and block heights, with canonical-only overlays', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  await openGeometryDisclosure(page, 'Bevel');
  await page.getByRole('slider', { name: 'Bevel width', exact: true }).press('Home');
  await importCanonical(page, 'Composition');
  await tab(page, 'Texturing').click();
  await openAdvancedCorrections(page);
  await expect(button(page, 'Continuous mesh')).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Landmark registration', { exact: true }).click();
  await button(page, 'Register artwork landmarks').click();
  const corner = page.getByRole('button', { name: /^Top corner/ }).first();
  await corner.press('Shift+ArrowDown');
  await button(page, 'Add transition points').click();
  const image = (await page.getByRole('img', { name: /^Original PNG/ }).boundingBox())!;
  for (const [x, y] of [[.30, .65], [.50, .72], [.70, .65]]) {
    await page.mouse.click(image.x + x * image.width, image.y + y * image.height);
  }
  await button(page, 'Done').click();
  const registration = (await snapshot(page)).texturing.landmarkRegistration;
  await expect(button(page, 'Continuous mesh')).toBeEnabled();
  await button(page, 'Continuous mesh').click();
  const strength = page.getByRole('slider', { name: 'Deformation strength', exact: true });
  await strength.press('Home');
  await button(page, 'Registered').click();
  const zero = await frame(page);
  await button(page, 'Existing projection').click();
  expect(await frame(page)).toBe(zero);
  await button(page, 'Continuous mesh').click();
  await strength.press('End');
  const unmarked = await frame(page);
  expect(unmarked).not.toBe(zero);
  await page.getByRole('checkbox', { name: 'Show mesh', exact: true }).check();
  const wired = await frame(page);
  expect(wired).not.toBe(unmarked);
  await page.getByRole('checkbox', { name: 'Show landmark constraints', exact: true }).check();
  expect(await frame(page)).not.toBe(wired);
  await tab(page, 'Composition').click();
  const arrangement = page.getByRole('combobox', { name: 'Arrangement', exact: true });
  await page.getByRole('checkbox', { name: 'Show geometry guides', exact: true }).uncheck();
  await arrangement.selectOption('pair');
  await place(page, 0);
  await place(page, 1);
  expect(Object.values((await snapshot(page)).composition.assignments)).toHaveLength(2);
  const painted = await frame(page);
  const before = await snapshot(page);
  const editMethod = async (method: 'Existing projection' | 'Continuous mesh') => {
    await tab(page, 'Texturing').click();
    await openAdvancedCorrections(page);
    await button(page, method).click();
  };
  const compositionFrame = async () => {
    await tab(page, 'Composition').click();
    return frame(page);
  };
  await tab(page, 'Texturing').click();
  await page.getByText('Edge diagnostics', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Artwork boundaries', exact: true }).check();
  expect(await compositionFrame()).not.toBe(painted);
  await tab(page, 'Texturing').click();
  await button(page, 'Reset diagnostics').click();
  expect(await compositionFrame()).toBe(painted);
  await editMethod('Existing projection');
  const baseline = await compositionFrame();
  expect(baseline).not.toBe(painted);
  await editMethod('Continuous mesh');
  expect(await compositionFrame()).toBe(painted);
  expect((await snapshot(page)).terrain).toEqual(before.terrain);
  expect((await snapshot(page)).composition.assignments).toEqual(before.composition.assignments);
  await button(page, 'Camera').click();
  await page.getByRole('slider', { name: 'Camera yaw', exact: true }).press('ArrowRight');
  const offAngle = await frame(page);
  await editMethod('Existing projection');
  expect(await compositionFrame()).not.toBe(offAngle);
  await editMethod('Continuous mesh');
  expect(await frame(page)).toBe(offAngle);
  expect(await compositionFrame()).toBe(offAngle);
  await button(page, 'Camera').click();
  await button(page, 'Reset camera').click();
  await tab(page, 'Geometry').click();
  await page.getByRole('slider', { name: 'Block Height', exact: true }).press('End');
  await editMethod('Existing projection');
  await tab(page, 'Composition').click();
  const deepBaseline = await frame(page);
  await editMethod('Continuous mesh');
  await expect(button(page, 'Continuous mesh')).toHaveAttribute('aria-pressed', 'true');
  const deepWithOverlays = await frame(page);
  const deepPaint = await compositionFrame();
  expect(deepPaint).not.toBe(deepBaseline);
  expect(deepWithOverlays).not.toBe(deepPaint);
  await tab(page, 'Texturing').click();
  expect((await snapshot(page)).texturing.landmarkRegistration).toEqual(registration);
});

test('allows an annotated hex to be placed explicitly without changing automatic correction rules', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=hex');
  await expect.poll(async () => {
    await place(page, 0);
    return (await snapshot(page)).selectedTile;
  }).toBe('0,0');
  await tab(page, 'Texturing').click();
  const png = await tintGeometryReference(page, await downloadGeometryReference(page), 'transparent', .5);
  await tab(page, 'Composition').click();
  const name = 'translucent-hex.png';
  await geometryImport(page, 'Composition').setInputFiles({ name, mimeType: 'image/png', buffer: png });
  await expect(artworkChoice(page, 'Composition', name, 'Needs review')).toHaveAttribute('aria-pressed', 'true');
  await expect(terrainRole(page, 'Top').getByRole('option', { name, exact: true })).toHaveCount(0);
  await expect(applyTerrainSetToAll(page)).toBeDisabled();
  await place(page, 0);
  expect((await snapshot(page)).composition.assignments).toEqual({});
  const arrangement = page.getByRole('combobox', { name: 'Arrangement', exact: true });
  await arrangement.selectOption('pair');
  expect((await snapshot(page)).composition.assignments).toEqual({});
  await arrangement.selectOption('single');
  await tab(page, 'Texturing').click();
  await openAdvancedCorrections(page);
  await expect(button(page, 'Corrected')).toBeDisabled();
  await page.getByText('Landmark registration', { exact: true }).click();
  await button(page, 'Register artwork landmarks').click();
  await page.getByRole('button', { name: /^Top corner/ }).first().press('ArrowDown');
  await button(page, 'Done').click();
  await button(page, 'Continuous mesh').click();
  await tab(page, 'Composition').click();
  await chooseTerrainArtwork(page, { Top: name });
  await place(page, 0);
  expect(Object.values((await snapshot(page)).composition.assignments)).toHaveLength(1);
  await expect(applyTerrainSetToAll(page)).toBeDisabled();
});
