import { expect, test } from 'vitest';
import { cliffInfluence, openCliffOutlet, placeCliffRuns } from '../studies/v2/terrain/cliff-guides';

function rectangle(w: number, h: number, withBeach = false) {
  const length = 2 * (w + h);
  return {
    length,
    sections: withBeach ? [
      { start: 0, sand: false }, { start: 28, sand: true }, { start: 52, sand: false },
      { start: w + h + 28, sand: true }, { start: w + h + 52, sand: false },
    ] : [{ start: 0, sand: false }],
    point(s: number) {
      s = (s + length) % length;
      if (s < w) return { x: s, y: 0 };
      if (s < w + h) return { x: w, y: s - w };
      if (s < 2 * w + h) return { x: 2 * w + h - s, y: h };
      return { x: 0, y: length - s };
    },
  };
}

test('one bank can support multiple inland rims separated by beaches', () => {
  const dryBank = ({ x, y }: { x: number; y: number }) => x > 0 && x < 80 && y > 0 && y < 36
    && !((y < 7 || y > 29) && x >= 28 && x <= 52) ? 1 : 0;
  const cliffs = placeCliffRuns(rectangle(80, 36, true), dryBank);
  const runs = cliffs.get(1)!;
  expect(runs.length).toBeGreaterThan(1);
  for (const run of runs) for (const { a, b } of run.segments) {
    expect(dryBank(a)).toBe(1);
    expect(dryBank(b)).toBe(1);
    expect(dryBank({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })).toBe(1);
  }
  expect(placeCliffRuns(rectangle(80, 36, true), dryBank)).toEqual(cliffs);
});

test('a skinny strip of rocky land has no supported cliff top', () => {
  const dryBank = ({ x, y }: { x: number; y: number }) => x > 0 && x < 80 && y > 0 && y < 8 ? 1 : 0;
  expect(placeCliffRuns(rectangle(80, 8), dryBank).size).toBe(0);
});

test('a low ridge outlet splits a cliff without removing the supported stretches beside it', () => {
  const segments = Array.from({ length: 30 }, (_, i) => ({ a: { x: i * 2, y: 3 }, b: { x: i * 2 + 2, y: 3 } }));
  const before = [{ segments, length: 60 }];
  const runs = openCliffOutlet(before, { saddle: { x: 30, y: 18 }, outlet: { x: 30, y: 9 } }, p => p.y > 0);
  expect(runs).toHaveLength(2);
  expect(runs[0].length + runs[1].length).toBeLessThan(60);
  for (const { segments } of runs) for (const { a, b } of segments) {
    expect(Math.abs(a.x - 30)).toBeGreaterThanOrEqual(6);
    expect(Math.abs(b.x - 30)).toBeGreaterThanOrEqual(6);
  }
  expect(cliffInfluence({ x: 12, y: 12 }, runs).axis).toMatchObject({ x: 1, y: 0 });
});
