import { expect, test } from '@playwright/test';
import { artworkChoice, artworkReference, chooseTerrainArtwork, createTerrainSet, downloadGeometryReference, geometryImport,
  geometryPanel, geometrySnapshot, geometryTab, openAdvancedCorrections, openGeometryDisclosure, terrainSetSelect,
  tintGeometryReference, type TerrainCompositionSnapshot, waitForFullGeometry } from './geometry-test-helpers';

type Block = { id: string; cellId: string; fromTop: number; top: number; bottom: number };
type Point = { x: number; y: number };
type Snapshot = {
  construction: { preferred: number; foundationBottom: number; blocks: Block[] };
  terrain: { foundationBottom: number; cells: { level: number }[] };
  screen: { anchors: Point[]; tops: { id: string; points: Point[] }[]; walls: unknown[]; scale: number };
  reframing: boolean;
  elevation: number;
  showWater: boolean;
  waterFaces: unknown[];
  composition: TerrainCompositionSnapshot;
  texturing: { registration: unknown; landmarks: unknown; reference: unknown };
};

for (const shape of ['square', 'hex'] as const) {
  test(`${shape} uses exact shared block dimensions and fixed-depth artwork in all three modes`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    const tab = (name: string) => geometryTab(page, name);
    const height = page.getByRole('slider', { name: 'Block Height', exact: true });
    const canvas = page.getByRole('img', { name: 'Reference geometry' });
    const state = () => geometrySnapshot<Snapshot>(page);
    const place = async (index: number) => canvas.click({ position: (await state()).screen.anchors[index] });
    const settle = () => expect.poll(async () => (await state()).reframing).toBe(false);
    const pixels = async () => {
      await settle();
      await canvas.hover({ position: { x: 2, y: 2 } });
      return canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    };
    const selectHeight = async (value: number) => {
      await tab('Geometry').click();
      if (value === 2.5) await height.press('End');
      else {
        await height.press('Home');
        for (let h = .5; h < value; h += .25) await height.press('ArrowRight');
      }
      await expect(height).toHaveValue(String(value));
      await settle();
    };
    const dimensions = (blocks: Block[]) => blocks.map(({ cellId, fromTop, bottom, top }) => [cellId, fromTop, bottom, top]);
    const layer = () => geometryPanel(page, 'Composition').getByRole('combobox', { name: 'Layer to paint', exact: true, includeHidden: true });
    await expect(height).toHaveValue('1');
    await place(0);
    await tab('Texturing').click();
    const exported = await downloadGeometryReference(page);
    const tinted = await tintGeometryReference(page, exported);
    await geometryImport(page, 'Texturing').setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: exported });
    await expect(artworkChoice(page, 'Texturing', 'first.png', 'Ready')).toHaveAttribute('aria-pressed', 'true');
    expect(await artworkReference(page)).toMatchObject({ topology: shape, referenceExtrusion: 2.5 });
    const registration = (await state()).texturing;

    await tab('Composition').click();
    await expect(layer()).toHaveCount(0);
    await geometryImport(page, 'Composition').setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: tinted });
    const first = artworkChoice(page, 'Composition', 'first.png', 'Ready');
    const second = artworkChoice(page, 'Composition', 'second.png', 'Ready');
    await expect(second).toBeVisible();
    await first.click();
    const { entries } = (await state()).composition;
    const a = entries.find(entry => entry.name === 'first.png')!.id;
    const b = entries.find(entry => entry.name === 'second.png')!.id;
    expect(a).not.toBe(b);
    await chooseTerrainArtwork(page, { Top: 'first.png', Middle: 'first.png', Bottom: 'second.png' });
    const grass = await terrainSetSelect(page).inputValue();
    await place(0);
    await canvas.hover({ position: { x: 2, y: 2 } });

    for (const value of [.5, 1, 2.5]) {
      await selectHeight(value);
      const { construction, screen } = await state();
      expect(construction.preferred).toBe(value);
      expect(construction.foundationBottom).toBe(-value);
      expect(dimensions(construction.blocks)).toEqual([['0,0', 0, -value, 0]]);
      const clay = await pixels();
      for (const mode of ['Texturing', 'Composition'] as const) {
        await tab(mode).click();
        const panel = geometryPanel(page, mode);
        await expect(panel.getByLabel('Import PNGs', { exact: true })).toBeVisible();
        await expect(panel.locator('input[type=file]')).toHaveCount(1);
        await expect(height).toBeHidden();
        expect(await pixels()).not.toBe(clay);
        const actual = await state();
        expect(actual.construction).toEqual(construction);
        expect(actual.terrain.foundationBottom).toBe(-value);
        expect(actual.screen).toEqual(screen);
        expect(actual.composition.assignments).toEqual({ '0,0': grass });
        expect(actual.composition.layerAssignments).toEqual({ '0,0': { 0: a } });
        if (mode === 'Texturing') {
          expect(actual.texturing).toEqual(registration);
          await expect(artworkChoice(page, mode, 'second.png', 'Ready')).toBeVisible();
        } else await expect(layer()).toHaveCount(0);
      }
    }

    await selectHeight(1);
    await page.getByRole('combobox', { name: 'Arrangement', exact: true }).selectOption('pair');
    await place(1);
    await page.getByRole('slider', { name: 'Selected tile elevation', exact: true }).fill('-0.5');
    await settle();
    const stacked = await state();
    expect(stacked.construction.foundationBottom).toBe(-1.5);
    expect(stacked.terrain.foundationBottom).toBe(-1.5);
    expect(dimensions(stacked.construction.blocks)).toEqual([
      ['0,0', 1, -1.5, -1], ['0,0', 0, -1, 0], ['1,0', 0, -1.5, -.5],
    ]);
    await tab('Composition').click();
    await expect(layer()).toHaveCount(0);
    expect((await state()).composition.layerAssignments).toEqual({ '0,0': { 0: a, 1: b }, '1,0': { 0: a } });
    const other = await createTerrainSet(page, 'Second set', { Top: 'second.png', Middle: 'first.png', Bottom: 'first.png' });
    await place(1);
    const { construction, composition } = await state();
    expect(construction).toEqual(stacked.construction);
    expect(composition.assignments).toEqual({ '0,0': grass, '1,0': other });
    expect(composition.layerAssignments).toEqual({ '0,0': { 0: a, 1: b }, '1,0': { 0: b } });
    await tab('Texturing').click();
    expect((await state()).construction).toEqual(stacked.construction);
    await openAdvancedCorrections(page);
    expect(await artworkReference(page)).toMatchObject({ topology: shape, referenceExtrusion: 2.5 });
    expect(await downloadGeometryReference(page)).toEqual(exported);
    await tab('Composition').click();
    const arrangement = geometryPanel(page, 'Composition').getByRole('combobox', { name: 'Arrangement', exact: true });
    await arrangement.selectOption('junction');
    const grown = (await state()).composition;
    expect(grown.assignments).toMatchObject(composition.assignments);
    expect(grown.layerAssignments).toMatchObject({ '0,0': { 0: a }, '1,0': { 0: b } });
    const newCells = Object.entries(grown.layerAssignments).filter(([id]) => !(id in composition.layerAssignments));
    expect(newCells.map(([, layers]) => layers)).toEqual(shape === 'square' ? [{ 0: b }, { 0: b }] : [{ 0: b }]);
    await arrangement.selectOption('pair');
    expect((await state()).composition.assignments).toEqual(composition.assignments);
    expect((await state()).composition.layerAssignments).toEqual({ '0,0': { 0: a }, '1,0': { 0: b } });
  });
}

test('previews and paints Top, repeated Middle and Bottom on the actual column blocks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  const tab = (name: string) => geometryTab(page, name);
  const state = () => geometrySnapshot<Snapshot>(page);
  const canvas = page.getByRole('img', { name: 'Reference geometry', exact: true });
  const clickTile = async (index: number) => canvas.click({ position: (await state()).screen.anchors[index] });
  const height = page.getByRole('slider', { name: 'Block Height', exact: true });
  const elevation = page.getByRole('slider', { name: 'Selected tile elevation', exact: true });
  const settle = async () => {
    await expect.poll(async () => (await state()).reframing).toBe(false);
    await waitForFullGeometry(page);
  };
  const roleFiles = {
    Top: 'green-top.png', Middle: 'red-middle.png', Bottom: 'blue-bottom.png',
  };
  const names = [...Object.values(roleFiles), 'library-preview.png'];
  await page.getByRole('combobox', { name: 'Arrangement', exact: true }).selectOption('pair');
  await height.press('Home');
  await clickTile(0);
  await elevation.fill('2');
  await settle();
  await tab('Texturing').click();
  const png = await downloadGeometryReference(page);
  const colored = await page.evaluate(async data => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      return [[-90, 0, -55], [0, -65, -55], [-110, -95, 0], [0, -90, 50]].map(offsets => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        // Shift color without weakening the painted top-to-wall contrast needed for registration.
        for (let i = 0; i < image.data.length; i += 4) {
          for (let c = 0; c < 3; c++) image.data[i + c] += offsets[c];
        }
        ctx.putImageData(image, 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
      });
    } finally { bitmap.close(); }
  }, [...png]);
  const fixtures = colored.map((data, i) => ({ name: names[i], buffer: Buffer.from(data, 'base64'), mimeType: 'image/png' }));
  await geometryImport(page, 'Texturing').setInputFiles(fixtures);
  await artworkChoice(page, 'Texturing', names[3], 'Ready').click();
  await tab('Geometry').click();
  await canvas.click({ position: { x: 2, y: 2 } });

  const cellId = '0,0';
  const fromTop = (snapshot: Snapshot) => snapshot.construction.blocks.filter(block => block.cellId === cellId)
    .sort((a, b) => a.fromTop - b.fromTop);
  const samples = async () => {
    await canvas.hover({ position: { x: 2, y: 2 } });
    await settle();
    const snapshot = await state();
    const tops = snapshot.screen.tops.find(top => top.id === cellId)!.points;
    // At the default oblique view, the square's +Y side is exposed and doesn't share an edge with cell 1,0.
    const front = { x: (tops[2].x + tops[3].x) / 2, y: (tops[2].y + tops[3].y) / 2 };
    const down = snapshot.screen.scale * Math.cos(snapshot.elevation * Math.PI / 180);
    const blocks = fromTop(snapshot);
    const points = [snapshot.screen.anchors[0], ...blocks.map(({ bottom, top }) => ({
      x: front.x, y: front.y + down * (blocks[0].top - (bottom + top) / 2),
    }))];
    return canvas.evaluate((surface: HTMLCanvasElement, points) => {
      const readback = document.createElement('canvas');
      readback.width = surface.width;
      readback.height = surface.height;
      const ctx = readback.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(surface, 0, 0);
      return points.map(({ x, y }) => [...ctx.getImageData(Math.floor(x * surface.width / surface.clientWidth),
        Math.floor(y * surface.height / surface.clientHeight), 1, 1).data]);
    }, points);
  };
  const hues = (pixels: number[][]) => pixels.map(([r, g, b]) =>
    g - r > 60 && g - b > 60 ? 'green' : b - r > 60 && b - g > 60 ? 'blue'
      : r - g > 60 && b - g > 60 ? 'magenta' : r - g > 60 && r - b > 60 ? 'red' : 'clay');
  const columnColors = ['green', 'green', 'red', 'red', 'red', 'blue'];
  const clay = await samples();
  expect(hues(clay)).toEqual(Array(6).fill('clay'));
  await tab('Texturing').click();
  const libraryPaint = await samples();
  expect(hues(libraryPaint)).toEqual(['magenta', 'magenta', 'clay', 'clay', 'clay', 'clay']);
  expect(libraryPaint.slice(2)).toEqual(clay.slice(2));
  await tab('Composition').click();
  const full = await createTerrainSet(page, 'Grass, soil and stone', roleFiles);
  const preview = await samples();
  expect(hues(preview)).toEqual(columnColors);
  expect((await state()).composition).toMatchObject({ assignments: {}, layerAssignments: {} });

  await clickTile(0);
  expect(await samples()).toEqual(preview);
  await tab('Texturing').click();
  expect(await samples()).toEqual(preview);
  await tab('Geometry').click();
  expect(await samples()).toEqual(clay);

  await tab('Composition').click();
  const partial = await createTerrainSet(page, 'Unfinished', { Bottom: roleFiles.Bottom });
  expect(await samples()).toEqual(preview); // Changing the selected set doesn't repaint an assigned column.
  await clickTile(0);
  expect((await state()).composition.assignments).toEqual({ [cellId]: partial });
  expect(hues(await samples())).toEqual(['clay', 'clay', 'clay', 'clay', 'clay', 'blue']);
  await tab('Texturing').click();
  expect(hues(await samples())).toEqual(['clay', 'clay', 'clay', 'clay', 'clay', 'blue']);
  await tab('Composition').click();
  await terrainSetSelect(page).selectOption(full);
  await clickTile(0);
  const { entries } = (await state()).composition;
  const [top, middle, bottom] = names.map(name => entries.find(entry => entry.name === name)!.id);

  await tab('Geometry').click();
  await clickTile(0);
  for (let count = 5; count >= 1; count--) {
    if (count < 5) await elevation.fill(String((count - 1) * .5));
    await settle();
    const actual = await state();
    expect(fromTop(actual).map(({ top, bottom }) => top - bottom)).toEqual(Array(count).fill(.5));
    expect(actual.composition.assignments).toEqual({ [cellId]: full });
    const expected = count === 1 ? [top] : [top, ...Array(count - 2).fill(middle), bottom];
    expect(actual.composition.layerAssignments).toEqual({
      [cellId]: Object.fromEntries(expected.entries()),
    });
  }

  await height.press('ArrowRight');
  await height.press('ArrowRight');
  await clickTile(1);
  await elevation.fill('-0.5');
  await settle();
  const wet = await state();
  expect(fromTop(wet).map(({ top, bottom }) => top - bottom)).toEqual([1, .5]);
  expect(wet.composition.layerAssignments).toEqual({ [cellId]: { 0: top, 1: bottom } });
  expect(wet.waterFaces).toHaveLength(1);
  expect(wet.showWater).toBe(true);
  const frame = async () => {
    await canvas.hover({ position: { x: 2, y: 2 } });
    await settle();
    return canvas.evaluate((surface: HTMLCanvasElement) => surface.toDataURL());
  };
  await tab('Composition').click();
  const wetPaint = await frame();
  expect((await state()).waterFaces).toEqual(wet.waterFaces);
  await tab('Geometry').click();
  await openGeometryDisclosure(page, 'Water');
  await page.getByRole('checkbox', { name: 'Show water', exact: true }).uncheck();
  await tab('Composition').click();
  expect(await frame()).not.toBe(wetPaint);
  expect((await state()).composition.layerAssignments).toEqual(wet.composition.layerAssignments);

  await tab('Geometry').click();
  await clickTile(1);
  await elevation.press('Home');
  await settle();
  await clickTile(0);
  await elevation.press('End');
  await settle();
  const extremes = await state();
  expect(extremes.terrain.cells.map(({ level }) => level)).toEqual([24, -16]);
  expect(extremes.construction.foundationBottom).toBe(-5);
  expect(fromTop(extremes).map(({ top, bottom }) => top - bottom)).toEqual(Array(11).fill(1));
  expect(extremes.composition.layerAssignments).toEqual({
    [cellId]: Object.fromEntries([top, ...Array(9).fill(middle), bottom].entries()),
  });
  await tab('Composition').click();
  expect(hues(await samples())).toEqual(['green', 'green', ...Array(9).fill('red'), 'blue']);
});
