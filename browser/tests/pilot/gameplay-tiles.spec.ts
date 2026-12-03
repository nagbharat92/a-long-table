import { expect, test } from '@playwright/test';

test('Island Tiles draws grass and the existing villagers without replacing the Gameplay board', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Gameplay: Island Tiles', exact: true }).click();
  await expect(page).toHaveURL(/#\/gameplay-tiles$/);
  const map = page.getByRole('img', { name: /^Hex island with illustrated grass/ });
  await expect(map).toBeVisible();
  const villagers = page.getByRole('img', { name: 'Villager', exact: true });
  await expect(villagers).toHaveCount(2);
  for (const hex of ['4,7', '8,7']) {
    const tile = page.locator(`.gameplay-tiles-villager[data-hex="${hex}"]`);
    const sprite = tile.getByRole('img', { name: 'Villager', exact: true });
    await expect(sprite).toBeVisible();
    await sprite.evaluate((image: HTMLImageElement) => image.decode());
    const shadow = tile.locator('.world-sprite-shadow');
    await expect(shadow).toBeVisible();
    await expect.poll(() => shadow.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d')!;
      const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
      return { contact: alpha(214, 154) > 100, cast: alpha(376, 90) > 0, slabFace: alpha(240, 278) };
    })).toEqual({ contact: true, cast: true, slabFace: 0 });
  }
  await expect(page.getByRole('group', { name: 'Hand' })).toHaveCount(0);
  type Snapshot = {
    hexes: { id: string; terrain: string; row: number }[];
    grass: { hex: string; variant: string }[];
    centers: { hex: string; x: number; y: number }[];
  };
  const read = () => page.evaluate(() => window.__pilot?.snapshot() as Snapshot);
  const start = await read();
  expect(start).toMatchObject({ columns: 14, rows: 16 });
  expect(start.grass.map(tile => tile.hex)).toEqual(start.hexes.filter(hex => hex.terrain === 'land').map(hex => hex.id));
  expect(new Set(start.grass.map(tile => tile.variant)).size).toBe(9);
  const yByHex = new Map(start.centers.map(({ hex, y }) => [hex, y]));
  const rowZero = yByHex.get('0,0')!;
  const rowPitch = yByHex.get('0,1')! - rowZero;
  expect(rowPitch).toBeGreaterThan(0);
  for (const { id, row } of start.hexes.filter(hex => hex.terrain === 'land')) {
    expect(yByHex.get(id)).toBeCloseTo(rowZero + row * rowPitch);
  }

  const pixels = await map.evaluate((canvas: HTMLCanvasElement, { centers, hexes }) => {
    const ctx = canvas.getContext('2d')!;
    const { width, height } = canvas.getBoundingClientRect();
    return centers.flatMap(({ x, y }, i) => {
      if (x < 0 || x >= width || y < 0 || y >= height) return [];
      return [{
        terrain: hexes[i].terrain,
        alpha: ctx.getImageData(Math.floor(x * canvas.width / width), Math.floor(y * canvas.height / height), 1, 1).data[3],
      }];
    });
  }, start);
  const grass = pixels.filter(({ terrain }) => terrain === 'land');
  expect(grass).toHaveLength(start.grass.length);
  expect(grass.every(({ alpha }) => alpha >= 250)).toBe(true);
  for (const terrain of ['water', 'beach', 'mountain']) {
    const samples = pixels.filter(pixel => pixel.terrain === terrain);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.every(({ alpha }) => alpha === 0)).toBe(true);
  }

  await page.keyboard.press('e');
  expect(await read()).toEqual(start);
  await page.reload();
  await expect(map).toBeVisible();
  expect((await read()).grass).toEqual(start.grass);

  await page.goto('/#/gameplay');
  await expect(page.getByRole('group', { name: 'Hand' }).getByRole('button')).toBeVisible();
  expect((await read()).hexes).toEqual(start.hexes);
});
