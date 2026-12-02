import { expect, test } from 'vitest';
import { createBeachFrontage } from '../src/texture-study/lowlands/coast-beaches';

test('beach frontage distinguishes water, grass and connected sand', () => {
  const rows = ['........', '.ssgggg.', '.ssggsg.', '.gggggg.', '........'];
  const width = rows[0].length;
  const outline = Uint8Array.from(rows.flatMap(row =>
    [...row].flatMap(cell => [cell === '.' ? 0 : 255, cell === 's' ? 255 : 0, 0, 255])));
  const { pixels } = createBeachFrontage(outline, width, rows.length, 2);
  const material = (x: number, y: number) => [...pixels.slice((y * width + x) * 4 + 2, (y * width + x + 1) * 4)];

  expect(material(2, 0)).toEqual([0, 0]);
  expect(material(2, 1)).toEqual([255, 255]);
  expect(material(3, 1)).toEqual([255, 0]);
  expect(material(5, 2)).toEqual([255, 0]);
});
