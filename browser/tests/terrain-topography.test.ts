import { expect, test } from 'vitest';
import { buildElevation, persistTopography, planTopography, readTopography, traceElevation } from '../studies/v2/terrain/topography';

test('equal elevation lines cross a linear ramp at exactly the corresponding heights', () => {
  const surface = {
    heights: Float32Array.of(0, 10, 20, 0, 10, 20),
    width: 3, step: 1, origin: { x: 0, y: 0 },
  };
  const result = traceElevation([surface], 1, 4);
  expect(result.levels).toEqual([4, 8, 12, 16, 20]);
  for (let i = 0; i < result.minor.length; i += 4) {
    expect(result.minor[i]).toBeCloseTo(result.minor[i + 2]);
    expect((result.minor[i] - 0.5) * 10 / 4).toBeCloseTo(Math.round((result.minor[i] - 0.5) * 10 / 4));
  }
  expect(result.index[0]).toBe(2.5);
  expect(traceElevation([surface], 1, 10).levels).toEqual([10, 20]);
  expect(traceElevation([surface], 2, 10).levels).toEqual([10, 20, 30, 40]);
});

test('ridge profiles control height and slope; the outlet grade descends to the coast', () => {
  const width = 64;
  const clearance = Float32Array.from({ length: width * width }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    return Math.max(0, Math.min(x - 5, y - 5, 58 - x, 58 - y));
  });
  const bank = { clearance, width, step: 1, origin: { x: 0, y: 0 } };
  const plain = { bank, rises: [] };
  const cliff = { a: { x: 8.5, y: 15.5 }, b: { x: 8.5, y: 48.5 } };
  const crest = { x: 31.5, y: 31.5 };
  const draft = { ...plain,
    rises: [{ crest, ridge: [{ x: 17.5, y: 31.5 }, crest, { x: 45.5, y: 31.5 }], strength: 0.65, reach: 20 }],
  };
  const baseline = buildElevation(plain, 20).heights;
  const heights = buildElevation(draft, 20).heights;
  const sample = (field: Float32Array, x: number, y: number) => field[y * width + x];
  expect(sample(heights, 4, 32)).toBe(0);
  const withCliffs = { ...draft, cliffs: [{ length: 33, segments: [cliff] }] };
  expect(buildElevation(withCliffs, 20).heights).toEqual(heights);
  expect(sample(heights, 31, 31)).toBeGreaterThan(sample(baseline, 31, 31));
  expect(sample(heights, 39, 31)).toBeGreaterThan(sample(heights, 31, 39));
  expect(sample(heights, 31, 41)).toBeGreaterThan(sample(heights, 31, 21));
  const outlet = { a: { x: 22.5, y: 32.5 }, b: { x: 11.5, y: 32.5 } };
  const graded = buildElevation({ ...draft, outlet }, 20);
  const cut = graded.heights;
  expect(graded.outletProfile?.end.x).toBeLessThan(6);
  for (let x = 22; x > 5; x--) expect(sample(cut, x - 1, 32)).toBeLessThan(sample(cut, x, 32));
  expect(sample(cut, 5, 32)).toBe(0);
  expect(sample(cut, 31, 50)).toBe(sample(heights, 31, 50));
  expect(sample(buildElevation(draft, 8).heights, 31, 44)).toBeLessThan(sample(heights, 31, 44));
});

test('topography control settings are bounded and persist without affecting other URL settings', () => {
  const query = new URLSearchParams('topoInterval=999&topoHeight=40.3&topoSlope=bad&seed=129547');
  const settings = readTopography(query);
  expect(settings).toEqual({ topoInterval: 12, topoHeight: 40, topoSlope: 20 });
  persistTopography(query, settings);
  expect(query.toString()).toBe('topoInterval=12&topoHeight=40&seed=129547');
  query.set('topoHeight', '-1');
  const flat = readTopography(query);
  expect(flat.topoHeight).toBe(0);
  persistTopography(query, flat);
  expect(query.get('topoHeight')).toBe('0');
  expect(readTopography(query).topoHeight).toBe(0);
});

test('the shortest slope run still has broad upper contours on both flanks', () => {
  const width = 129, center = 64;
  const clearance = Float32Array.from({ length: width * width }, (_, i) =>
    Math.min(i % width, Math.floor(i / width), width - 1 - i % width, width - 1 - Math.floor(i / width)));
  const crest = { x: center + 0.5, y: center + 0.5 };
  const bank = { clearance, width, step: 1, origin: { x: 0, y: 0 } };
  const ridge = [{ ...crest, x: crest.x - 26 }, crest, { ...crest, x: crest.x + 26 }];
  const plain = buildElevation({ bank, rises: [] }, 8);
  const shaped = buildElevation({ bank, rises: [{ crest, ridge, reach: 33, strength: 0.86 }] }, 8);
  const lift = (x: number, y: number) => shaped.heights[y * width + x] - plain.heights[y * width + x];
  const peak = lift(center, center);
  expect(lift(center, center - 10)).toBeGreaterThan(0.65 * peak);
  expect(lift(center, center + 10)).toBeGreaterThan(0.65 * peak);
  expect(lift(center + 18, center)).toBeGreaterThan(lift(center, center + 18));
});

test('slope variation is seeded, bends open slopes and preserves the coast, crest and outlet', () => {
  const width = 160, height = width, step = 1;
  const clearance = Float32Array.from({ length: width * height }, (_, i) =>
    Math.max(0, Math.min(i % width - 8, Math.floor(i / width) - 8, 151 - i % width, 151 - Math.floor(i / width))));
  const bank = { clearance, width, step, origin: { x: 0, y: 0 } };
  const crest = { x: 80.5, y: 80.5 };
  const input = {
    bank,
    rises: [{ crest, ridge: [{ x: 58.5, y: 80.5 }, crest, { x: 103.5, y: 80.5 }], strength: 0.65, reach: 36 }],
    outlet: { a: { x: 80.5, y: 55.5 }, b: { x: 9.5, y: 28.5 } },
  };
  const layout = { width, height, step };
  const settings = { topoHeight: 45, topoSlope: 20, topoInterval: 5 };
  const plan = planTopography([input], layout, 129547);
  const base = plan(settings, false);
  const varied = plan(settings, true);
  const index = (x: number, y: number) => y * width + x;
  for (const [x, y] of [[4, 38], [11, 90], [80, 80], [64, 49]]) {
    expect(varied.heights[index(x, y)]).toBe(base.heights[index(x, y)]);
  }
  expect(Math.max(...varied.heights)).toBe(settings.topoHeight);
  expect(varied.heights[index(99, 99)]).not.toBe(base.heights[index(99, 99)]);
  expect(varied.heights).toEqual(planTopography([input], layout, 129547)(settings, true).heights);
  expect(varied.heights[index(99, 99)]).not.toBe(planTopography([input], layout, 760784)(settings, true).heights[index(99, 99)]);
  expect(plan({ ...settings, topoInterval: 8 }, true)).toBe(varied);
  const flat = plan({ ...settings, topoHeight: 0 }, true);
  expect(flat.heights.every(height => height === 0)).toBe(true);
  expect(traceElevation([flat], 1, settings.topoInterval).levels).toEqual([]);
});
