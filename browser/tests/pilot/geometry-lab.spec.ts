import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { arrangementWater, buildElevatedArrangement, buildFlatArrangement, buildPrimitive, Point } from '../../src/geometry-lab/geometry';
import { artworkOption, downloadGeometryReference, geometryImport, openAdvancedCorrections } from './geometry-test-helpers';

type LabState = {
  topology: 'square' | 'hex';
  terrain: ReturnType<typeof buildElevatedArrangement>;
  waterFaces: ReturnType<typeof arrangementWater>;
  selectedTile?: string;
  layout: ReturnType<typeof buildFlatArrangement>;
  arrangement: string;
  tile: ReturnType<typeof buildPrimitive>;
  yaw: number;
  elevation: number;
  guides: boolean;
  reframing: boolean;
  screen: { top: Point[]; anchor: Point; walls: Point[][]; anchors: Point[]; edges: Point[][]; outline: Point[];
    tops: { points: Point[] }[]; scale: number };
};
const snapshot = (page: Page) => page.evaluate(() => window.__pilot?.snapshot() as LabState);
const settled = (page: Page) => expect.poll(async () => (await snapshot(page)).reframing).toBe(false);
async function openCamera(page: Page) {
  const elevation = page.getByRole('slider', { name: 'Camera elevation' });
  if (!await elevation.isVisible()) await page.getByRole('button', { name: 'Camera', exact: true }).click();
  await expect(elevation).toBeVisible();
}

async function expectCentered(page: Page) {
  const { screen } = await snapshot(page);
  const box = (await page.getByRole('img', { name: 'Reference geometry' }).boundingBox())!;
  const points = [...screen.tops.flatMap(top => top.points), ...screen.walls.flat()];
  for (const [axis, size] of [['x', box.width], ['y', box.height]] as const) {
    const min = Math.min(...points.map(p => p[axis])), max = Math.max(...points.map(p => p[axis]));
    expect((min + max) / 2).toBeCloseTo(size / 2, 6);
    expect(min).toBeGreaterThanOrEqual(0);
    expect(max).toBeLessThanOrEqual(size);
  }
}

test('opens the same route with only the primitive controls and measurements', async ({ page }) => {
  await page.goto('./#/');
  await page.getByRole('link', { name: 'Geometry Lab', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Geometry Lab', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Geometry Lab' })).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Reference geometry' })).toBeVisible();
  await expectCentered(page);
  const panel = page.getByRole('complementary', { name: 'Inspector', exact: true });
  await expect(panel.getByRole('tab', { name: 'Geometry' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText(['Terrain', 'Elevation', 'Water']);
  await expect(panel.getByRole('button')).toHaveText(['Square', 'Regular hex', 'Reset elevations']);
  await expect(panel.getByRole('slider')).toHaveCount(2);
  await expect(panel.getByRole('slider', { name: 'Selected tile elevation' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Show geometry guides' })).toBeChecked();
  await expect(panel.getByRole('checkbox', { name: 'Show water' })).toBeChecked();
  await expect(panel.getByRole('checkbox')).toHaveCount(1);
  await expect(panel.getByRole('combobox')).toHaveCount(1);
  await expect(panel.getByRole('combobox', { name: 'Arrangement' })).toHaveValue('single');
  await expect(page.getByText('Preview settings', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Camera', exact: true })).toBeVisible();
  await page.getByText('Geometry information', { exact: true }).click();
  const depth = panel.getByRole('slider', { name: 'Extrusion' });
  await expect(depth).toHaveAttribute('min', '0');
  await expect(depth).toHaveAttribute('max', '1.5');
  await expect(depth).toHaveAttribute('step', '0.25');
  await expect(depth).toHaveValue('0.5');
  const square = await snapshot(page);
  await expect(panel.locator('dd')).toHaveText(['6.25 units²', '2.500 units', '4', '0.50 units', '3.125 units³', '1', '6.25 units²']);
  await panel.getByRole('button', { name: 'Regular hex' }).click();
  await expect(panel.locator('dd')).toHaveText(['6.25 units²', '2.686 units', '6', '0.50 units', '3.125 units³', '1', '6.25 units²']);
  const hex = await snapshot(page);
  expect(hex.tile.area).toBeCloseTo(square.tile.area, 12);
  await depth.press('Home');
  const flat = await snapshot(page);
  expect(flat.tile.walls).toHaveLength(0);
  expect(flat.screen.walls).toHaveLength(0);
  expect(flat.tile.volume).toBe(0);
  await depth.press('End');
  const thick = await snapshot(page);
  expect(thick.tile.extrusion).toBe(1.5);
  expect(thick.tile.top).toEqual(flat.tile.top);
  expect(thick.tile.anchor).toEqual({ x: 0, y: 0, z: 0 });
});

test('preview angles leave world geometry, anchors and scale alone and reset to the canonical projection', async ({ page }) => {
  await page.goto('./#/geometry-lab?shape=hex&fixture=coast'); // Legacy links no longer select scenes.
  await expect(page.getByRole('region', { name: 'Geometry Lab', exact: true })).toBeVisible();
  const before = await snapshot(page);
  await openCamera(page);
  const yaw = page.getByRole('slider', { name: 'Camera yaw' });
  const elevation = page.getByRole('slider', { name: 'Camera elevation' });
  await yaw.press('ArrowRight');
  await elevation.press('End');
  const after = await snapshot(page);
  expect([after.yaw, after.elevation]).toEqual([46, 90]);
  expect(after.tile).toEqual(before.tile);
  expect(after.layout).toEqual(before.layout);
  expect(after.screen.anchor).toEqual(before.screen.anchor);
  expect(after.screen.scale).toBe(before.screen.scale);
  expect(after.screen.top).not.toEqual(before.screen.top);
  expect(after.screen.walls).toHaveLength(0);
  await page.getByRole('button', { name: 'Reset camera' }).click();
  await expect(yaw).toHaveAttribute('aria-valuetext', '45°');
  await expect(elevation).toHaveAttribute('aria-valuetext', '40°');
  await settled(page);
  expect(await snapshot(page)).toEqual(before);
  await expectCentered(page);
});

for (const shape of ['square', 'hex'] as const) {
  test(`${shape} tiles are picked from the viewport and refit only after elevation input settles`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    await page.getByText('Geometry information', { exact: true }).click();
    const arrangement = page.getByRole('combobox', { name: 'Arrangement' });
    const height = page.getByRole('slider', { name: 'Selected tile elevation' });
    const canvas = page.getByRole('img', { name: 'Reference geometry' });
    for (const preset of ['single', 'pair', 'junction', 'cluster']) {
      await arrangement.selectOption(preset);
      const { screen } = await snapshot(page);
      for (const [i, point] of screen.anchors.entries()) {
        await canvas.click({ position: point });
        const state = await snapshot(page);
        const { address: { i: col, j: row } } = state.terrain.cells[i];
        expect(state.selectedTile).toBe(`${col},${row}`);
      }
    }

    await arrangement.selectOption('pair');
    let before = await snapshot(page);
    await canvas.click({ position: before.screen.anchors[0] });
    await height.press('End');
    const raised = await snapshot(page);
    expect(raised.terrain.cells.map(tile => tile.level)).toEqual([8, 0]);
    expect(raised.screen.scale).toBe(before.screen.scale);
    expect(raised.screen.anchors[1]).toEqual(before.screen.anchors[1]);
    expect(raised.screen.anchors[0].y).toBeLessThan(before.screen.anchors[0].y);
    expect(raised.reframing).toBe(true);
    await expect(page.locator('.geometry-measurements').first().locator('dd').last()).toHaveText('15.625 units³');

    await openCamera(page);
    await page.getByRole('slider', { name: 'Camera yaw' }).press('End');
    await settled(page);
    await page.getByRole('slider', { name: 'Camera elevation' }).press('End');
    await settled(page);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('checkbox', { name: 'Show geometry guides' }).check();
    before = await snapshot(page);
    await canvas.click({ position: before.screen.anchors[1] });
    await height.press('End');
    expect((await snapshot(page)).terrain.cells.map(tile => tile.level)).toEqual([8, 8]);
    await page.getByRole('button', { name: 'Reset elevations' }).click();
    const reset = await snapshot(page);
    expect(reset.terrain.cells.map(tile => tile.level)).toEqual([0, 0]);
    expect([reset.yaw, reset.elevation, reset.screen.scale, reset.guides, reset.tile.extrusion])
      .toEqual([before.yaw, before.elevation, before.screen.scale, true, before.tile.extrusion]);
  });

  test(`${shape} shows elevation help and distinguishes selectable roofs from walls and empty space`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    const viewport = page.getByRole('group', { name: 'Geometry viewport' });
    const height = page.getByRole('slider', { name: 'Selected tile elevation' });
    await expect(height).toHaveAccessibleDescription(/Select a tile top to edit its elevation.*Sea level/);
    await expect(height).toBeDisabled();
    const rect = (await viewport.boundingBox())!;
    const move = ({ x, y }: Point) => page.mouse.move(rect.x + x, rect.y + y);
    const { screen } = await snapshot(page);
    const canvas = page.getByRole('img', { name: 'Reference geometry' });
    const [a, b] = screen.top;
    const edgePixels = () => canvas.evaluate((element, p) => {
      if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected the geometry canvas');
      const ctx = element.getContext('2d');
      if (!ctx) throw new Error('Expected a 2D context');
      const x = Math.round(p.x * element.width / element.clientWidth);
      const y = Math.round(p.y * element.height / element.clientHeight);
      return [...ctx.getImageData(x - 1, y - 1, 3, 3).data];
    }, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const beforeHover = await edgePixels();
    await move(screen.anchor);
    await expect(viewport).toHaveCSS('cursor', 'pointer');
    expect(await edgePixels()).not.toEqual(beforeHover);
    await expect(height).toBeDisabled();
    await page.mouse.down();
    await page.mouse.up();
    await expect(height).toBeEnabled();
    await height.press('End');
    await settled(page);
    const raised = (await snapshot(page)).screen;
    await expectCentered(page);
    await move(raised.anchors[0]);
    await expect(viewport).toHaveCSS('cursor', 'pointer');
    const wall = raised.walls[0];
    await move({
      x: wall.reduce((sum, p) => sum + p.x / wall.length, 0),
      y: wall.reduce((sum, p) => sum + p.y / wall.length, 0),
    });
    await expect(viewport).toHaveCSS('cursor', 'grab');
    await move({ x: 8, y: 8 });
    await expect(viewport).toHaveCSS('cursor', 'grab');
    expect((await snapshot(page)).selectedTile).toBe('0,0');
  });

  test(`${shape} keeps the view steady through a held tile elevation drag and fits on release`, async ({ page }) => {
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    const before = await snapshot(page);
    await page.getByRole('img', { name: 'Reference geometry' }).click({ position: before.screen.anchor });
    const height = page.getByRole('slider', { name: 'Selected tile elevation' });
    const box = (await height.boundingBox())!;
    await page.mouse.move(box.x + 8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2, { steps: 4 });
    await expect(height).toHaveValue('2');
    await page.waitForTimeout(500);
    const held = await snapshot(page);
    expect(held.reframing).toBe(false);
    expect(held.screen.scale).toBe(before.screen.scale);
    expect(held.screen.walls).not.toEqual(before.screen.walls);
    await page.mouse.up();
    await settled(page);
    await expectCentered(page);
  });

  test(`${shape} arrangements preserve controls and paint the shared top without seams`, async ({ page }) => {
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    await page.getByText('Geometry information', { exact: true }).click();
    const arrangement = page.getByRole('combobox', { name: 'Arrangement' });
    const depth = page.getByRole('slider', { name: 'Extrusion' });
    const guides = page.getByRole('checkbox', { name: 'Show geometry guides' });
    const canvas = page.getByRole('img', { name: 'Reference geometry' });
    await depth.press('ArrowRight');
    await openCamera(page);
    await page.getByRole('slider', { name: 'Camera yaw' }).press('ArrowRight');
    await page.getByRole('slider', { name: 'Camera elevation' }).press('ArrowRight');
    await guides.check();
    const opening = await snapshot(page);
    for (const [value, count] of [['single', 1], ['pair', 2], ['junction', shape === 'square' ? 4 : 3], ['cluster', shape === 'square' ? 9 : 7]] as const) {
      await arrangement.selectOption(value);
      await settled(page);
      const state = await snapshot(page);
      expect([state.yaw, state.elevation, state.tile.extrusion, state.guides])
        .toEqual([opening.yaw, opening.elevation, .75, true]);
      expect(state.layout.tiles).toHaveLength(count);
      await expect(page.locator('.geometry-measurements').last().locator('dd')).toHaveText([String(count), `${(count * 6.25).toFixed(2)} units²`]);
    }

    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await settled(page);
    const fitted = await snapshot(page);
    const exterior = new Set(fitted.layout.exterior.map(edge => edge.id));
    const joins = fitted.screen.edges.flatMap(([a, b], i) => exterior.has(fitted.layout.gridEdges[i].id) ? []
      : [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }]);
    const sample = (points: Point[]) => canvas.evaluate((element, samples) => {
      if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected the geometry canvas');
      const ctx = element.getContext('2d');
      if (!ctx) throw new Error('Expected a 2D context');
      return samples.map(({ x, y }) => {
        const px = Math.floor(x * element.width / element.clientWidth);
        const py = Math.floor(y * element.height / element.clientHeight);
        return Array.from(ctx.getImageData(px, py, 1, 1).data);
      });
    }, points);
    const marked = await sample(joins);
    await guides.uncheck();
    const [clay] = await sample(fitted.screen.anchors.slice(0, 1));
    expect(clay[3]).toBe(255);
    expect(marked.every(pixel => pixel.some((value, i) => value !== clay[i]))).toBe(true);
    expect(await sample(joins)).toEqual(joins.map(() => clay));
    await depth.press('Home');
    const flat = await snapshot(page);
    expect(flat.layout.tiles).toEqual(fitted.layout.tiles);
    expect(flat.screen.walls).toHaveLength(0);
    await settled(page);
    await expectCentered(page);
    const flatJoins = (await snapshot(page)).screen.edges.flatMap(([a, b], i) => exterior.has(flat.layout.gridEdges[i].id) ? []
      : [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }]);
    expect(await sample(flatJoins)).toEqual(flatJoins.map(() => clay));
  });
}

      test('shares the scene across modes and refits to the docked inspector', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('./#/geometry-lab');
        const canvas = page.getByRole('img', { name: 'Reference geometry' });
        await canvas.click({ position: (await snapshot(page)).screen.anchor });
        const tileElevation = page.getByRole('slider', { name: 'Selected tile elevation' });
        await tileElevation.press('ArrowRight');
        await settled(page);
        const initial = await snapshot(page);
        const handle = (await canvas.elementHandle())!;
        await page.getByRole('tab', { name: 'Texturing' }).click();
        await expect(page.getByRole('heading', { name: 'Artwork library', exact: true })).toBeVisible();
        await expect(page.getByRole('slider', { name: 'Selected tile elevation' })).toBeHidden();
        expect(await canvas.evaluate((current, original) => current === original, handle)).toBe(true);
        await page.getByRole('tab', { name: 'Geometry', exact: true }).click();
        await expect(tileElevation).toHaveValue('0.25');
        expect((await snapshot(page)).terrain).toEqual(initial.terrain);
        const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true });
        const toggle = page.getByRole('button', { name: 'Inspector', exact: true });
        const width = (await canvas.boundingBox())!.width;
        const toolbar = page.getByRole('group', { name: 'Geometry view controls' });
        const checkDock = async () => {
          const [view, dock] = await Promise.all([canvas.boundingBox(), toolbar.boundingBox()]);
          expect(view!.y).toBe(0);
          expect(view!.height).toBe(960);
          expect(dock!.x + dock!.width / 2).toBeCloseTo(view!.x + view!.width / 2, 0);
          const screen = (await snapshot(page)).screen;
          const bottom = Math.max(...[...screen.tops.flatMap(top => top.points), ...screen.walls.flat()].map(p => p.y));
          expect(bottom + view!.y).toBeLessThan(dock!.y);
        };
        await checkDock();
        await toggle.click();
        await expect(inspector).toBeHidden();
        await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(width);
        await expect(async () => { await expectCentered(page); await checkDock(); }).toPass();
        await toggle.click();
        await expect(inspector).toBeVisible();
        await expect.poll(async () => (await canvas.boundingBox())!.width).toBe(width);
        await expect(async () => { await expectCentered(page); await checkDock(); }).toPass();
      });

      test('exports canonical transparent geometry and projects a PNG without changing the source or scene', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('./#/geometry-lab');
        const canvas = page.getByRole('img', { name: 'Reference geometry' });
        await canvas.click({ position: (await snapshot(page)).screen.anchor });
        await page.getByRole('tab', { name: 'Texturing' }).click();
        const save = () => downloadGeometryReference(page);
        const state = await snapshot(page);
        const png = await save();
        expect(png.toString('hex', 0, 8)).toBe('89504e470d0a1a0a');
        expect(png[25]).toBe(6); // PNG truecolor with alpha.
        expect(Math.max(png.readUInt32BE(16), png.readUInt32BE(20))).toBe(1024);
        const alpha = await page.evaluate(async data => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
          try {
            const surface = document.createElement('canvas');
            surface.width = bitmap.width;
            surface.height = bitmap.height;
            const context = surface.getContext('2d')!;
            context.drawImage(bitmap, 0, 0);
            return [...context.getImageData(0, 0, 1, 1).data, ...context.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data];
          } finally { bitmap.close(); }
        }, [...png]);
        expect(alpha[3]).toBe(0);
        expect(alpha[7]).toBe(255);
        expect(await snapshot(page)).toEqual(state);
        await openCamera(page);
        await page.getByRole('slider', { name: 'Camera yaw' }).press('End');
        await settled(page);
        await page.getByRole('button', { name: 'Zoom in' }).click();
        expect(await save()).toEqual(png);
        await openCamera(page);
        await page.getByRole('button', { name: 'Reset camera' }).click();
        await settled(page);
        const sample = async () => {
          const point = (await snapshot(page)).screen.anchor;
          return canvas.evaluate((el, at) => {
            if (!(el instanceof HTMLCanvasElement)) throw new Error('Expected canvas');
            return [...el.getContext('2d')!.getImageData(
              Math.floor(at.x * el.width / el.clientWidth) + 10, Math.floor(at.y * el.height / el.clientHeight) + 10, 1, 1,
            ).data];
          }, point);
        };
        const clay = await sample();
        await geometryImport(page, 'Texturing').setInputFiles(fileURLToPath(
          new URL('../../src/world-art-lab/grass/grass-01.png', import.meta.url),
        ));
        await expect(artworkOption(page, 'Texturing', 'grass-01.png', 'Needs review')).toHaveAttribute('aria-selected', 'true');
        const preview = page.getByRole('img', { name: 'Original artwork preview' });
        await expect(preview).toBeVisible();
        await expect(page.getByText('Artwork reference: 0.50 units (square)', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Registered', exact: true })).toHaveAttribute('aria-pressed', 'true');
        expect(await sample()).not.toEqual(clay);
        const source = await preview.getAttribute('src');
        const x = page.getByRole('slider', { name: 'Horizontal offset' });
        await x.press('End');
        expect(await sample()).toEqual(clay);
        await page.getByRole('tab', { name: 'Geometry', exact: true }).click();
        await page.getByRole('tab', { name: 'Texturing' }).click();
        await expect(x).toHaveValue('100');
        await expect(preview).toHaveAttribute('src', source!);
        await page.getByRole('button', { name: 'Reset registration' }).click();
        expect(await sample()).not.toEqual(clay);
        await page.getByRole('button', { name: 'Clay', exact: true }).click();
        expect(await sample()).toEqual(clay);
        await page.getByRole('button', { name: 'Remove selected artwork', exact: true }).click();
        await expect(preview).toBeHidden();
        await expect(x).toBeDisabled();
      });
for (const shape of ['square', 'hex'] as const) {
  test(`${shape} submerged tiles stay selectable and water can be hidden without changing terrain`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    const canvas = page.getByRole('img', { name: 'Reference geometry' });
    const height = page.getByRole('slider', { name: 'Selected tile elevation' });
    const water = page.getByRole('checkbox', { name: 'Show water' });
    await expect(height).toHaveAttribute('min', '-2');
    await expect(height).toHaveAttribute('max', '2');
    await canvas.click({ position: (await snapshot(page)).screen.anchors[0] });
    await height.press('Home');
    await settled(page);
    const wet = await snapshot(page);
    expect(wet.terrain.cells.map(tile => tile.level)).toEqual([-8]);
    expect(wet.terrain.foundationBottom).toBe(-2.5);
    expect(wet.waterFaces).toHaveLength(1);
    expect(wet.waterFaces[0].vertices.every(point => point.z === 0)).toBe(true);

    await openCamera(page);
    await page.getByRole('slider', { name: 'Camera elevation' }).press('End');
    await settled(page);
    const at = (await snapshot(page)).screen.anchors[0];
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + at.x, box.y + at.y);
    await expect(page.getByText('Tile elevation: −2.00 units', { exact: true })).toBeVisible();
    await canvas.click({ position: at });
    expect((await snapshot(page)).selectedTile).toBe('0,0');
    await page.mouse.move(box.x + box.width + 10, box.y + 10);
    const terrain = (await snapshot(page)).terrain;
    const pixels = () => canvas.evaluate((el, point) => {
      if (!(el instanceof HTMLCanvasElement)) throw new Error('Expected canvas');
      const ctx = el.getContext('2d');
      if (!ctx) throw new Error('Expected 2D context');
      return [...ctx.getImageData(Math.floor(point.x * el.width / el.clientWidth) + 10,
        Math.floor(point.y * el.height / el.clientHeight) + 10, 1, 1).data];
    }, at);
    const tinted = await pixels();
    await water.uncheck();
    expect(await pixels()).not.toEqual(tinted);
    expect((await snapshot(page)).terrain).toEqual(terrain);
    await page.getByRole('button', { name: 'Reset elevations' }).click();
    expect((await snapshot(page)).waterFaces).toHaveLength(0);
    expect((await snapshot(page)).terrain.cells[0].level).toBe(0);
  });
}

test('eases to the new center after arrangement changes and waits for extrusion release', async ({ page }) => {
  await page.goto('./#/geometry-lab');
  const opening = await snapshot(page);
  await page.getByRole('combobox', { name: 'Arrangement' }).selectOption('cluster');
  await expect.poll(async () => {
    const { arrangement, reframing, screen } = await snapshot(page);
    return arrangement === 'single' && reframing && screen.scale < opening.screen.scale;
  }, { intervals: [20] }).toBe(true);
  await settled(page);
  expect((await snapshot(page)).arrangement).toBe('cluster');
  await expectCentered(page);
  const cluster = await snapshot(page);
  await page.getByRole('combobox', { name: 'Arrangement' }).selectOption('single');
  await expect.poll(async () => {
    const { arrangement, reframing, screen } = await snapshot(page);
    return arrangement === 'single' && reframing && screen.scale > cluster.screen.scale;
  }, { intervals: [20] }).toBe(true);
  await settled(page);
  await expectCentered(page);

  await page.getByRole('combobox', { name: 'Arrangement' }).selectOption('pair');
  await settled(page);
  const before = await snapshot(page);
  const depth = page.getByRole('slider', { name: 'Extrusion' });
  const { x, y, width, height } = (await depth.boundingBox())!;
  const centerY = y + height / 2;
  await page.mouse.move(x + 8 + (width - 16) / 6, centerY);
  await page.mouse.down();
  await page.mouse.move(x + width - 8, centerY, { steps: 4 });
  await expect(depth).toHaveValue('1.5');
  // Hold longer than both the debounce and animation to catch a premature reframe.
  await page.waitForTimeout(500);
  const held = await snapshot(page);
  expect(held.screen.scale).toBe(before.screen.scale);
  expect(held.screen.anchor).toEqual(before.screen.anchor);
  expect(held.screen.walls).not.toEqual(before.screen.walls);
  await page.mouse.up();
  await settled(page);
  expect((await snapshot(page)).screen.anchor).not.toEqual(before.screen.anchor);
  await expectCentered(page);
});

test('double-clicking a thumb restores only that slider, not a double-click on the track', async ({ page }) => {
  await page.goto('./#/geometry-lab');
  const depth = page.getByRole('slider', { name: 'Extrusion' });
  const elevation = page.getByRole('slider', { name: 'Camera elevation' });
  const yaw = page.getByRole('slider', { name: 'Camera yaw' });
  await depth.press('End');
  await openCamera(page);
  await elevation.press('End');
  await yaw.press('End');

  const yawTrack = (await yaw.boundingBox())!;
  await page.mouse.dblclick(yawTrack.x + yawTrack.width * .75, yawTrack.y + yawTrack.height / 2);
  expect((await snapshot(page)).yaw).toBeGreaterThan(240);
  await yaw.press('End');

  for (const [control, value, text] of [
    [depth, '0.5', '0.50 units'], [elevation, '40', '40°'], [yaw, '45', '45°'],
  ] as const) {
    if (control !== depth) await openCamera(page);
    const box = (await control.boundingBox())!;
    const thumbSize = await control.evaluate(input => parseFloat(getComputedStyle(input).getPropertyValue('--slider-thumb-size')));
    await page.mouse.dblclick(box.x + box.width - thumbSize / 2, box.y + box.height / 2);
    await expect(control).toHaveValue(value);
    await expect(control).toHaveAttribute('aria-valuetext', text);
    const state = await snapshot(page);
    expect([state.tile.extrusion, state.elevation, state.yaw]).toEqual(
      control === depth ? [.5, 90, 360] : control === elevation ? [.5, 40, 360] : [.5, 40, 45],
    );
  }
});

test('draws the guides on the actual projected vertices, anchor and visible wall edges', async ({ page }) => {
  await page.goto('./#/geometry-lab?shape=hex');
  const canvas = page.getByRole('img', { name: 'Reference geometry' });
  await expect(canvas).toBeVisible();
  const { screen } = await snapshot(page);
  const samplePoints = [...screen.top, screen.anchor, ...screen.walls.map(([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }))];
  const pixels = () => canvas.evaluate((element, points) => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error('Expected the geometry canvas');
    const ctx = element.getContext('2d');
    if (!ctx) throw new Error('Expected a 2D context');
    const dx = element.width / element.clientWidth, dy = element.height / element.clientHeight;
    return points.map(({ x, y }) => Array.from(ctx.getImageData(Math.round(x * dx) - 1, Math.round(y * dy) - 1, 3, 3).data));
  }, samplePoints);
  await page.getByRole('checkbox', { name: 'Show geometry guides' }).uncheck();
  const unmarked = await pixels();
  await page.getByRole('checkbox', { name: 'Show geometry guides' }).check();
  const marked = await pixels();
  expect(marked.map((pixel, i) => pixel.some((value, j) => value !== unmarked[i][j]))).toEqual(samplePoints.map(() => true));
  expect((await snapshot(page)).screen).toEqual(screen);
});

test('preserves independent landmark and uniform settings through the inline editor', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  const canvas = page.getByRole('img', { name: 'Reference geometry' });
  await canvas.click({ position: (await snapshot(page)).screen.anchor });
  await page.getByRole('tab', { name: 'Texturing' }).click();
  await openAdvancedCorrections(page);
  const edit = page.getByRole('button', { name: 'Edit landmarks', exact: true });
  await expect(edit).toBeDisabled();
  await geometryImport(page, 'Texturing').setInputFiles(fileURLToPath(
    new URL('../../src/world-art-lab/grass/grass-01.png', import.meta.url),
  ));
  await expect(artworkOption(page, 'Texturing', 'grass-01.png', 'Needs review')).toHaveAttribute('aria-selected', 'true');
  await expect(edit).toBeEnabled();
  const registered = page.getByRole('button', { name: 'Registered', exact: true });
  const offset = page.getByRole('slider', { name: 'Horizontal offset' });
  await offset.press('End');
  const state = () => page.evaluate(() => (window.__pilot?.snapshot() as {
    editingLandmarks: boolean; texturing: { landmarks: Point[]; style: string; registration: { x: number } };
  }));
  const initial = await state();
  expect(initial.texturing.landmarks).toHaveLength(7);
  const geometry = (await snapshot(page)).terrain;
  await edit.click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
  expect((await state()).editingLandmarks).toBe(true);
  const rear = page.getByRole('button', { name: 'Top back', exact: true });
  const box = (await rear.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 5, { steps: 4 });
  await page.mouse.up();
  const moved = (await state()).texturing.landmarks;
  expect(moved).not.toEqual(initial.texturing.landmarks);
  expect(moved.filter((p, index) => p.x !== initial.texturing.landmarks[index].x || p.y !== initial.texturing.landmarks[index].y)).toHaveLength(1);
  const sourceControls = page.getByRole('group', { name: 'Source PNG camera controls' });
  await sourceControls.getByRole('button', { name: 'Zoom in' }).click();
  await sourceControls.getByRole('button', { name: 'Fit', exact: true }).click();
  expect((await state()).texturing.landmarks).toEqual(moved);
  const movedRear = (await rear.boundingBox())!;
  const front = (await page.getByRole('button', { name: 'Top front', exact: true }).boundingBox())!;
  await page.mouse.move(movedRear.x + movedRear.width / 2, movedRear.y + movedRear.height / 2);
  await page.mouse.down();
  await page.mouse.move(front.x + front.width / 2, front.y + front.height / 2 + 20);
  await expect(page.getByText('Move rejected. Last valid position kept.', { exact: true })).toBeVisible();
  await page.mouse.up();
  expect((await state()).texturing.landmarks).toEqual(moved);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  expect((await state()).editingLandmarks).toBe(false);
  await expect(page.getByRole('button', { name: 'Corrected', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await snapshot(page)).terrain).toEqual(geometry);
  await registered.click();
  await expect(offset).toHaveValue('100');
  expect((await state()).texturing.landmarks).toEqual(moved);
  await page.getByRole('button', { name: 'Reset landmarks', exact: true }).click();
  expect((await state()).texturing.landmarks).not.toEqual(moved);
  expect((await state()).texturing.landmarks).not.toEqual(initial.texturing.landmarks);
  await page.getByRole('button', { name: 'Auto-detect landmarks', exact: true }).click();
  expect((await state()).texturing.landmarks).toEqual(initial.texturing.landmarks);
  await expect(offset).toHaveValue('100');
});

test('keeps keyboard zoom and fit usable at a narrow width, without changing Gameplay', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  const viewport = page.getByRole('group', { name: 'Geometry viewport' });
  await expect(viewport).toBeVisible();
  const scale = (await snapshot(page)).screen.scale;
  await viewport.focus();
  await page.keyboard.press('=');
  expect((await snapshot(page)).screen.scale).toBeGreaterThan(scale);
  await page.keyboard.press('0');
  expect((await snapshot(page)).screen.scale).toBe(scale);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.goto('./#/gameplay');
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'gameplay');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('slider', { name: 'Extrusion' })).toHaveCount(0);
});

test('restores a portable .50 artwork reference and keeps it independent of the scene', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  const canvas = page.getByRole('img', { name: 'Reference geometry' });
  await canvas.click({ position: (await snapshot(page)).screen.anchor });
  const extrusion = page.getByRole('slider', { name: 'Extrusion', exact: true });
  await expect(extrusion).toHaveValue('0.5');
  await page.getByRole('tab', { name: 'Texturing' }).click();
  const download = (label: string) => downloadGeometryReference(page, label);
  const png = await download('Export canonical geometry reference');
  const json = await download('Export reference JSON');
  expect(JSON.parse(json.toString()).referenceExtrusion).toBe(.5);
  await page.reload();
  await canvas.click({ position: (await snapshot(page)).screen.anchor });
  await page.getByRole('tab', { name: 'Texturing' }).click();
  await geometryImport(page, 'Texturing').setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: png });
  await expect(artworkOption(page, 'Texturing', 'reference.png', 'Ready')).toHaveAttribute('aria-selected', 'true');
  await openAdvancedCorrections(page);
  const ref = page.getByText('Artwork reference: 0.50 units (square)', { exact: true });
  await expect(ref).toBeVisible();
  await page.getByRole('tab', { name: 'Geometry', exact: true }).click();
  await expect(extrusion).toHaveValue('0.5');
  await extrusion.press('ArrowLeft');
  await expect(extrusion).toHaveValue('0.25');
  for (let i = 0; i < 3; i++) await extrusion.press('ArrowRight');
  await page.getByRole('slider', { name: 'Selected tile elevation' }).press('ArrowUp');
  await page.getByRole('tab', { name: 'Texturing' }).click();
  await expect(ref).toBeVisible();
  expect(JSON.parse((await download('Export reference JSON')).toString())).toEqual(JSON.parse(json.toString()));
  await geometryImport(page, 'Texturing').setInputFiles(fileURLToPath(new URL('../../src/world-art-lab/forest-art/forest-02.png', import.meta.url)));
  await expect(artworkOption(page, 'Texturing', 'reference.png', 'Ready')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('option', { name: /^forest-02\.png (Ready|Needs review)$/ }).click();
  await expect(page.getByText('Artwork reference: 1.00 units (square)', { exact: true })).toBeVisible();
  const [dialog] = await Promise.all([
    page.waitForEvent('dialog').then(async prompt => { await prompt.accept(); return prompt.message(); }),
    page.getByLabel('Load reference JSON').setInputFiles({ name: 'reference.json', mimeType: 'application/json', buffer: json }),
  ]);
  expect(dialog).toContain('Replace this artwork’s reference');
  await expect(ref).toBeVisible();
  await page.getByRole('button', { name: 'Auto-detect landmarks' }).click();
  await expect(page.getByRole('button', { name: 'Corrected', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Edit landmarks', exact: true }).click();
  await page.getByRole('button', { name: 'Top back', exact: true }).press('ArrowDown');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const landmarks = await page.evaluate(() => (window.__pilot?.snapshot() as { texturing: { landmarks: Point[] } }).texturing.landmarks);
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Auto-detect landmarks' }).click();
  expect(await page.evaluate(() => (window.__pilot?.snapshot() as { texturing: { landmarks: Point[] } }).texturing.landmarks)).toEqual(landmarks);
  await artworkOption(page, 'Texturing', 'reference.png', 'Ready').click();
  await expect(ref).toBeVisible();
  expect(JSON.parse((await download('Export reference JSON')).toString())).toEqual(JSON.parse(json.toString()));
});

test('keeps the last manual mapping when automatic detection cannot find a silhouette', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  await page.getByRole('img', { name: 'Reference geometry' }).click({ position: (await snapshot(page)).screen.anchor });
  await page.getByRole('tab', { name: 'Texturing' }).click();
  const opaque = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480; canvas.height = 368;
    const context = canvas.getContext('2d')!;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await geometryImport(page, 'Texturing').setInputFiles({
    name: 'opaque-regression.png', mimeType: 'image/png', buffer: Buffer.from(opaque, 'base64'),
  });
  await expect(artworkOption(page, 'Texturing', 'opaque-regression.png', 'Needs review')).toHaveAttribute('aria-selected', 'true');
  await openAdvancedCorrections(page);
  await page.getByRole('button', { name: 'Edit landmarks' }).click();
  await page.getByRole('button', { name: 'Top back', exact: true }).press('ArrowDown');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const current = () => page.evaluate(() => (window.__pilot?.snapshot() as { texturing: { landmarks: Point[] } }).texturing.landmarks);
  const manuallyEdited = await current();
  const [dialog] = await Promise.all([
    page.waitForEvent('dialog').then(async prompt => { await prompt.accept(); return prompt.message(); }),
    page.getByRole('button', { name: 'Auto-detect landmarks' }).click(),
  ]);
  expect(dialog).toContain('Replace the manually edited landmarks');
  await expect(artworkOption(page, 'Texturing', 'opaque-regression.png', 'Needs review')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/Previous landmarks kept\./)).toBeVisible();
  expect(await current()).toEqual(manuallyEdited);
  await expect(page.getByRole('button', { name: 'Corrected', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
