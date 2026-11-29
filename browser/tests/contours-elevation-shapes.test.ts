import { expect, test } from 'vitest';
import { fitElevationShape } from '../studies/v2/contours/base-elevation-shapes';
import { planTopography, readTopography, traceElevation } from '../studies/v2/contours/topography';

const width = 128, height = 100, step = 1;
const origin = { x: 0, y: 0 };
const clearance = Float32Array.from({ length: width * height }, (_, i) => {
  const x = i % width, y = Math.floor(i / width);
  return Math.min(x, y, width - x - 1, height - y - 1);
});
const bank = { width, step, origin, clearance };
const layout = { width, height, step };
const settings = { ...readTopography(new URLSearchParams()), topoHeight: 26, topoSlope: 21, topoInterval: 7 };
const hill = (x: number, y: number, width: number) => ({
  crest: { x, y }, ridge: [{ x: x - 15, y }, { x, y }, { x: x + 15, y }], width,
});
const main = hill(37.5, 48.5, 33);
const secondary = hill(83.5, 48.5, 21);
const options = { secondary, outlet: { saddle: { x: 60.5, y: 49.5 }, outlet: { x: 60.5, y: 43.5 } } };
const sample = (heights: Float32Array, { x, y }: { x: number; y: number }) =>
  heights[Math.floor(y) * width + Math.floor(x)];

test('one node fits paths and independently declines a summit if it cannot keep a valley open', () => {
  const fit = (seed: number) => fitElevationShape(bank, main, () => true, seed, [], options);
  const range = fit(129547)!;
  expect(range).toEqual(fit(129547));
  expect(new Set(Array.from({ length: 16 }, (_, seed) => JSON.stringify(fit(seed + 1)?.shape.crest))).size).toBeGreaterThan(1);
  expect(range.shape.valley).toBeDefined();
  expect(range.markers.map(point => point.label)).toEqual(expect.arrayContaining(['Saddle', 'Valley outlet', 'H2: Lower summit']));
  const single = fitElevationShape(bank, main, point => point.x < 54, 314159, [], options)!;
  expect(single.shape.valley).toBeUndefined();
  expect(single.markers).toHaveLength(1);
  expect(fitElevationShape(bank, main, () => false, 15507, [], options)).toBeUndefined();
});

test('one height field resolves the crest, valley, contours, and protected shore', () => {
  const shape = fitElevationShape(bank, main, () => true, 129547, [], options)!.shape;
  const input = [{ bank, shape }];
  const generate = planTopography(input, layout, 129547);
  const field = generate(settings, false);
  const again = planTopography(input, layout, 129547)(settings, false);
  expect(field.heights).toEqual(again.heights);
  const h1 = sample(field.heights, main.crest), h2 = sample(field.heights, secondary.crest);
  const saddle = fitElevationShape(bank, main, () => true, 129547, [], options)!.markers.find(p => p.label === 'Saddle')!;
  expect(h1).toBeCloseTo(26);
  expect(h2).toBeLessThan(h1);
  expect(sample(field.heights, saddle)).toBeLessThan(h2);
  const valley = shape.valley!.map(point => sample(field.heights, point));
  expect(valley[0]).toBeGreaterThan(valley[2]);
  expect(valley[1]).toBeGreaterThanOrEqual(valley[2]);
  expect(valley[2]).toBe(0);
  expect(field.heights.every((z, i) => clearance[i] > 5 || z === 0)).toBe(true);
  expect(generate({ ...settings, topoInterval: 8 }, false)).toBe(field);
  expect(traceElevation([field], 1, 7).levels).toEqual([7, 14, 21]);
});

test('unsupported banks are flat and narrow banks keep lower relief', () => {
  const flat = planTopography([{ bank }], layout, 15507)(settings, false);
  expect(flat.heights.every(height => height === 0)).toBe(true);
  const narrow = hill(37.5, 48.5, 11);
  const shape = fitElevationShape(bank, narrow, () => true, 760784, [], options)!.shape;
  expect(shape.valley).toBeUndefined();
  const field = planTopography([{ bank, shape }], layout, 760784)(settings, false);
  expect(sample(field.heights, narrow.crest)).toBeLessThan(settings.topoHeight * 0.5);
});
