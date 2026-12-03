import { expect, test } from 'vitest';
import type { ElevationShape } from '../studies/v2/contours/base-elevation-shapes';
import type { CliffRun } from '../studies/v2/contours/cliff-guides';
import { lowlandRelief } from '../studies/v2/contours/lowland-relief';
import { planTopography } from '../studies/v2/contours/topography';

const width = 196, height = 152, step = 1;
const origin = { x: 0, y: 0 };
const clearance = Float32Array.from({ length: width * height }, (_, i) => {
  const x = i % width, y = Math.floor(i / width);
  return Math.min(x, y, width - x - 1, height - y - 1);
});
const bank = { width, step, origin, clearance };
const layout = { width, height, step };
const settings = { topoHeight: 26, topoLowlandHeight: 8, topoSlope: 21, topoInterval: 2 };
const shape: ElevationShape = {
  width: 43,
  crest: [{ x: 40.5, y: 44.5, height: 0.3 }, { x: 70.5, y: 58.5, height: 1 }, { x: 111.5, y: 56.5, height: 0.3 }],
  valley: [{ x: 93.5, y: 80.5, height: 0.2 }, { x: 93.5, y: 106.5, height: 0 }],
};
const cliffs: CliffRun[] = [{ length: 60, segments: [{ a: { x: 125, y: 120 }, b: { x: 185, y: 120 } }] }];

test('contour extensions are deterministic and preserve protected heights', () => {
  const inputs = [{ bank, shape, cliffs }];
  const generate = planTopography(inputs, layout, 129547);
  for (const vary of [false, true]) {
    const peaks = generate(settings, vary).heights;
    const terrain = generate(settings, vary, true).heights;
    const delta = terrain.map((z, i) => z - peaks[i]);
    expect(terrain).toEqual(planTopography(inputs, layout, 129547)(settings, vary, true).heights);
    expect(terrain).not.toEqual(planTopography(inputs, layout, 760784)(settings, vary, true).heights);
    expect(Math.max(...delta)).toBeGreaterThan(2);
    expect(Math.max(...delta)).toBeLessThanOrEqual(settings.topoLowlandHeight);
    expect(delta.filter(z => z > 0.25).length).toBeGreaterThan(500);
    for (let i = 0; i < delta.length; i++) {
      expect(delta[i]).toBeGreaterThanOrEqual(0);
      if (clearance[i] <= 8 || peaks[i] >= settings.topoLowlandHeight + 3) expect(delta[i]).toBe(0);
    }
    for (let y = 81; y <= 105; y++) expect(delta[y * width + 93]).toBe(0);
    for (let x = 126; x < 185; x++) expect(delta[120 * width + x]).toBe(0);
    expect(generate({ ...settings, topoInterval: 7 }, vary, true).heights).toBe(terrain);
    expect(generate(settings, vary).heights).toEqual(peaks);
  }
});

test('unsupported banks and zero relief stay flat', () => {
  const narrow = { ...bank, clearance: clearance.map(z => Math.min(z, 12)) };
  expect(planTopography([{ bank: narrow }], layout, 129547)(settings, false, true).heights.every(z => z === 0)).toBe(true);
  expect(planTopography([{ bank, shape }], layout, 129547)({ ...settings, topoHeight: 0, topoLowlandHeight: 0 }, false, true)
    .heights.every(z => z === 0)).toBe(true);
});

test('a steep mountain joins the lowland without a trough, and their heights adjust independently', () => {
  const ridge: ElevationShape = {
    width: 42, crest: [{ x: 95.5, y: 30.5, height: 0.9 }, { x: 95.5, y: 120.5, height: 0.9 }],
  };
  const generate = planTopography([{ bank, shape: ridge }], layout, 58535);
  const steep = { ...settings, topoHeight: 66, topoSlope: 8 };
  const at = (field: Float32Array, x: number) => field[75 * width + x];
  const full = generate(steep, false, true).heights;
  const lowerPeaks = generate({ ...steep, topoHeight: 18 }, false, true).heights;
  const noPeaks = generate({ ...steep, topoHeight: 0 }, false, true).heights;
  const higherLowland = generate({ ...steep, topoLowlandHeight: 14 }, false, true).heights;
  expect(at(full, 95)).toBeCloseTo(66 * 0.9);
  expect(at(higherLowland, 95)).toBe(at(full, 95));
  expect(at(lowerPeaks, 95)).toBeCloseTo(18 * 0.9);
  expect(at(full, 135)).toBeGreaterThan(2);
  expect(at(lowerPeaks, 135)).toBe(at(full, 135));
  expect(at(noPeaks, 135)).toBe(at(full, 135));
  expect(at(higherLowland, 135)).toBeGreaterThan(at(full, 135));
  for (const sign of [-1, 1]) {
    for (let distance = 1; distance <= 35; distance++) {
      expect(at(full, 95 + sign * distance)).toBeLessThanOrEqual(at(full, 95 + sign * (distance - 1)) + 0.001);
    }
  }
});

test('a straight ridge extends beyond the original slope and descends toward the shore without a second hill', () => {
  const heights = Float32Array.from(clearance, (_, i) => Math.max(0, 0.9 - Math.abs(i % width - 95) * 0.065));
  const ridge: ElevationShape = {
    width: 42, crest: [{ x: 95.5, y: 30.5, height: 0.9 }, { x: 95.5, y: 120.5, height: 0.9 }],
  };
  const lift = lowlandRelief(bank, { heights, width, step, origin }, 129547, ridge);
  const across = [112, 124, 136, 148, 160, 172, 190].map(x => lift[75 * width + x]);
  expect(across[0]).toBeGreaterThan(0.10);
  expect(across[4]).toBeGreaterThan(0.02);
  expect(across[6]).toBe(0);
  expect(across.slice(1).every((z, i) => z <= across[i])).toBe(true);
});
