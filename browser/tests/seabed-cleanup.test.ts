import { expect, test } from 'vitest';
import { cleanSeabed, reefLevel } from '../src/shape-study/seabed-cleanup';

function fixture(width: number, height: number) {
  const raw = new Uint8Array(width * height * 4);
  const at = (x: number, y: number) => y * width + x;
  function patch(x: number, y: number, w: number, h: number, level: number, lip = false) {
    const cells: number[] = [];
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      const i = at(x + dx, y + dy);
      raw[i * 4] = level;
      raw[i * 4 + 1] = Number(lip) * 255;
      cells.push(i);
    }
    return cells;
  }
  return { patch, clean: (gap: number) => cleanSeabed(raw, width, height, gap) };
}

test('drops footprints below 12 cells, preserves larger shapes and protects the shoreline lip', () => {
  const { patch, clean } = fixture(35, 18);
  const exactlyTwelve = patch(1, 2, 4, 3, reefLevel);
  const diagonalSpeck = patch(5, 5, 1, 1, reefLevel);
  const eleven = patch(9, 3, 11, 1, reefLevel);
  const lip = patch(1, 13, 1, 1, 1, true);
  const joinedTread = patch(2, 13, 2, 1, 2);
  const shelfScrap = patch(12, 12, 2, 2, 3);
  const wideShelf = patch(22, 12, 4, 3, 3);
  const field = clean(1);
  expect(exactlyTwelve.every(i => field[i] === reefLevel)).toBe(true);
  expect([...diagonalSpeck, ...eleven, ...shelfScrap].every(i => field[i] === 0)).toBe(true);
  expect(lip.every(i => field[i] === 1)).toBe(true);
  expect(joinedTread.every(i => field[i] === 2)).toBe(true);
  expect(wideShelf.every(i => field[i] === 3)).toBe(true);
});

test('measures the gap from the shelf in two dimensions and filters shards left by clipping', () => {
  const { patch, clean } = fixture(36, 24);
  const shelf = patch(4, 4, 4, 4, 2);
  const near = patch(11, 4, 4, 4, reefLevel);
  const diagonal = patch(11, 11, 4, 4, reefLevel);
  const far = patch(22, 4, 4, 4, reefLevel);
  const narrow = clean(2.5);
  expect([...near, ...diagonal, ...far].every(i => narrow[i] === reefLevel)).toBe(true);
  const wide = clean(4);
  // The straight-on patch has two columns left, but eight cells is too small to keep.
  expect(near.every(i => wide[i] === 0)).toBe(true);
  expect([...diagonal, ...far].every(i => wide[i] === reefLevel)).toBe(true);
  expect(shelf.every(i => narrow[i] === 2 && wide[i] === 2)).toBe(true);
  expect(clean(2.5)).toEqual(narrow);
});
