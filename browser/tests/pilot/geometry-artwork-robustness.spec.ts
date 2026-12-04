import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Point } from '../../src/geometry-lab/geometry';
import { applyTerrainSetToAll, artworkChoice, artworkReference, chooseTerrainArtwork, createTerrainSet,
  geometryImport, geometrySnapshot, geometryTab, openAdvancedCorrections, terrainSetSelect,
  type TerrainCompositionSnapshot, waitForFullGeometry } from './geometry-test-helpers';

const sourceDirectory = process.env.GEOMETRY_CUBE_FIXTURES;
const plain = 'Isometric Grassy Earth Terrain Cube.png';
const detailed = 'Isometric Grassy Terrain Cube.png';
const pair = [plain, detailed] as const;
type State = {
  screen: { anchors: Point[] };
  texturing: { landmarks: Point[]; deformation: { method: string } };
  composition: TerrainCompositionSnapshot;
  construction: { preferred: number; blocks: { top: number; bottom: number }[] };
  reframing: boolean;
};

test('registers the original grass cubes and clips them in uniform and mixed compositions', async ({ page }, info) => {
  test.skip(!sourceDirectory, 'Set GEOMETRY_CUBE_FIXTURES to the directory containing the two original cube PNGs.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  const state = () => geometrySnapshot<State>(page);
  const canvas = page.getByRole('img', { name: 'Reference geometry' });
  const selectTile = async (index: number) => canvas.click({ position: (await state()).screen.anchors[index] });
  const capture = async (name: string) => {
    await expect.poll(async () => (await state()).reframing).toBe(false);
    await waitForFullGeometry(page);
    await canvas.hover({ position: { x: 2, y: 2 } });
    const path = info.outputPath(`${name}.png`);
    await canvas.screenshot({ path });
    await info.attach(name, { path, contentType: 'image/png' });
  };
  await geometryTab(page, 'Texturing').click();
  await geometryImport(page, 'Texturing').setInputFiles(pair.map(name => join(sourceDirectory!, name)));
  await openAdvancedCorrections(page);
  for (const name of pair) {
    await artworkChoice(page, 'Texturing', name, 'Ready').click();
    const diagnostics = page.getByRole('status').filter({ hasText: 'Canonical alpha coverage before padding' });
    await expect(diagnostics).toContainText('Weakest outline edge: 100.0% support');
    await expect(diagnostics).toContainText(/Canonical alpha coverage before padding: (?:98|99)\.\d%/);
    const { landmarks, deformation } = (await state()).texturing;
    expect(deformation.method).toBe('mesh');
    // Approximate, independently visible corners of these 1254 px source images.
    const corners = [[627, 60], [1108, 376], [626, 697], [144, 376], [1110, 872], [627, 1190], [144, 872]];
    expect(landmarks).toHaveLength(corners.length);
    for (const [{ x, y }, [px, py]] of landmarks.map((point, i) => [point, corners[i]] as const)) {
      expect(Math.hypot(x - px, y - py)).toBeLessThan(12);
    }
    expect(await artworkReference(page)).toMatchObject({ referenceExtrusion: 2.5 });
  }
  await capture('single-detailed');
  await geometryTab(page, 'Composition').click();
  await page.getByRole('combobox', { name: 'Arrangement' }).selectOption('cluster');
  const roles = (name: string) => ({ Top: name, Middle: name, Bottom: name });
  await chooseTerrainArtwork(page, roles(detailed));
  const uniformSet = await terrainSetSelect(page).inputValue();
  await applyTerrainSetToAll(page).click();
  expect(Object.values((await state()).composition.assignments)).toEqual(Array(9).fill(uniformSet));
  await capture('uniform-nine');
  const mixedSet = await createTerrainSet(page, 'Plain grass', roles(plain));
  await selectTile(4);
  const mixedAssignments = (await state()).composition.assignments;
  const mixed = Object.values(mixedAssignments);
  expect(mixed.filter(set => set === mixedSet)).toHaveLength(1);
  expect(mixed.filter(set => set === uniformSet)).toHaveLength(8);
  await capture('mixed-nine');
  await geometryTab(page, 'Geometry').click();
  await selectTile(4);
  await page.getByRole('slider', { name: 'Selected tile elevation', exact: true }).fill('2');
  for (const height of ['1', '0.5', '2.5']) {
    await geometryTab(page, 'Geometry').click();
    await page.getByRole('slider', { name: 'Block Height', exact: true }).fill(height);
    const { construction } = await state();
    expect(construction.preferred).toBe(Number(height));
    expect(construction.blocks.every(block => block.top - block.bottom <= Number(height))).toBe(true);
    expect(Math.max(...construction.blocks.map(block => block.top))).toBe(2);
    await geometryTab(page, 'Composition').click();
    expect((await state()).composition.assignments).toEqual(mixedAssignments);
    await capture(`mixed-stack-${height}`);
  }

  // Restore the detailed PNG in the state produced by the old failed import, in this test's IndexedDB only.
  const failedId = (await state()).composition.entries.find(entry => entry.name === detailed)!.id;
  await page.evaluate(async id => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('a-long-table-geometry-lab');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('artwork', 'readwrite');
        const store = tx.objectStore('artwork');
        const read = store.get(id);
        read.onsuccess = () => {
          const entry = read.result;
          if (!entry) { tx.abort(); return; }
          delete entry.correction;
          delete entry.landmarkRegistration;
          delete entry.quality;
          entry.preparation = { status: 'review', detail: 'More than one material transition could be the front top edge.' };
          entry.deformation = { method: 'existing', strength: 1 };
          entry.style = 'registered';
          store.put(entry);
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('Missing artwork to retry.'));
      });
    } finally { db.close(); }
  }, failedId);
  await page.reload();
  await geometryTab(page, 'Texturing').click();
  await artworkChoice(page, 'Texturing', detailed, 'Needs review').click();
  await openAdvancedCorrections(page);
  await page.getByRole('button', { name: 'Auto-detect landmarks' }).click();
  await expect(artworkChoice(page, 'Texturing', detailed, 'Ready')).toBeVisible();
  expect((await state()).texturing.deformation.method).toBe('mesh');
  await page.reload();
  await geometryTab(page, 'Texturing').click();
  for (const name of pair) await expect(artworkChoice(page, 'Texturing', name, 'Ready')).toBeVisible();
});

test('prepares and places the bundled sand and bedrock in the Island preset', async ({ page }) => {
  await page.goto('./#/geometry-lab?arrangement=island');
  for (const name of ['Pale Sand', 'Golden Sand', 'Mossy Bedrock']) {
    await expect(artworkChoice(page, 'Composition', `Island - ${name}.png`, 'Ready')).toBeVisible();
  }
  await expect.poll(async () => Object.keys((await geometrySnapshot<State>(page)).composition.assignments).length).toBe(32);
  const { composition } = await geometrySnapshot<State>(page);
  expect(new Set(Object.values(composition.assignments))).toEqual(new Set(['island-beach', 'island-dune', 'island-rock']));
  await waitForFullGeometry(page);
});
