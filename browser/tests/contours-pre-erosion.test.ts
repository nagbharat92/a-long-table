import { expect, test } from 'vitest';
import { baseShape } from '../studies/v2/contours/base-shape';
import { createPreErosion, type PreErosionSettings } from '../studies/v2/contours/pre-erosion';
import { interactiveFieldFactor, type Surface } from '../studies/v2/contours/topography';

const settings: PreErosionSettings = {
  distanceDirections: 9, distanceSkew: 0.28, distanceAngle: 0,
  distanceAngularJitter: 0.22, distanceFalloff: 0.64, distanceFalloffJitter: 0, distanceSeed: 63128,
  apertureSize: 0.04, apertureAntialiased: true, shearStrength: 0.31, shearSeed: 20674,
};
const origin = { x: -72, y: -44 };
const sample = ({ heights, width, step }: Surface, x: number, y: number) =>
  heights[Math.floor(y / step) * width + Math.floor(x / step)];
const peak = (surface: Surface) => surface.heights.reduce((highest, z) => Math.max(highest, z), 0);

// Two irregular promontories with a dry neck rather than two pre-authored height fields.
const shore = [[10, 36], [23, 15], [42, 10], [58, 15], [69, 43], [85, 32], [92, 21],
  [114, 16], [134, 28], [142, 45], [137, 65], [122, 76], [105, 76], [88, 62], [76, 54],
  [66, 51], [57, 70], [36, 82], [16, 71], [7, 53]];
const headlands = baseShape(12, 150, 90, 1, origin, (x, y) => {
  let inside = false;
  for (const [i, [a, b]] of shore.entries()) {
    const [c, d] = shore[(i + 1) % shore.length];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside;
  }
  return inside;
}, []);

test('directional boundary hits alone give two broad faceted masses separated by a low neck', () => {
  const { distance } = createPreErosion()(headlands, settings, 40);
  expect(peak(distance)).toBe(40);
  expect(sample(distance, 73, 48)).toBeLessThan(9);
  expect(headlands.samples[48 * headlands.width + 73]).toBe(1);
  let west = 0, east = 0;
  for (const [i, z] of distance.heights.entries()) {
    if (z > 24) {
      if (i % distance.width < 73) west++;
      else east++;
    }
  }
  expect(west).toBeGreaterThan(300);
  expect(east).toBeGreaterThan(170);
  // Cardinal rays have planar sides and meet in an angular crest, not a radial dome.
  const rectangle = baseShape(1, 41, 31, 1, origin, () => true, []);
  const { distance: facets } = createPreErosion()(rectangle, {
    ...settings, distanceDirections: 4, distanceAngularJitter: 0, distanceSkew: 0,
  }, 1);
  expect(sample(facets, 8, 24)).toBe(sample(facets, 21, 24));
  expect(sample(facets, 8, 15)).toBe(sample(facets, 32, 15));
  expect(sample(facets, 8, 15)).toBeLessThan(sample(facets, 21, 15));
});

test('rotation, skew, seeded ray jitter and falloff influence Distance, not an added texture', () => {
  const generate = createPreErosion();
  const reference = generate(headlands, settings, 1).distance;
  for (const change of [{ distanceDirections: 6 }, { distanceAngle: 33.25 }, { distanceSkew: 0.8 },
    { distanceAngularJitter: 0.6 }, { distanceFalloffJitter: 0.6 }, { distanceSeed: 304 }]) {
    const variant = generate(headlands, { ...settings, ...change }, 1).distance;
    expect(variant.heights.some((z, i) => Math.abs(z - reference.heights[i]) > 0.025)).toBe(true);
    expect(peak(variant)).toBe(1);
  }
  const steeper = generate(headlands, { ...settings, distanceFalloff: 1 }, 1).distance;
  expect(steeper.heights.every((z, i) => z <= reference.heights[i])).toBe(true);
  expect(sample(steeper, 48, 30)).toBeLessThan(sample(reference, 48, 30));
  // In a one-ray inspection case, the wet cell, not a distant bank, terminates a run.
  const split = baseShape(2, 32, 9, 1, origin, x => Math.floor(x) !== 10, []);
  const { distance } = generate(split, { ...settings, distanceDirections: 1, distanceAngularJitter: 0 }, 1);
  expect(sample(distance, 9, 4)).toBe(sample(distance, 31, 4));
  expect(sample(distance, 8, 4)).toBeGreaterThan(sample(distance, 9, 4));
});

test('Aperture widens existing crests by a grayscale disk max, with optional subpixel rim', () => {
  const box = baseShape(1, 145, 97, 1, origin, (x, y) => x >= 8 && x < 137 && y >= 8 && y < 89, []);
  const radius = 4.2;
  const apertureSize = 1 - (1 - radius / (0.82 * 40.5)) ** 0.25;
  const generate = createPreErosion();
  const states = { ...settings, apertureSize };
  const hard = generate(box, { ...states, apertureAntialiased: false }, 1);
  const aa = generate(box, states, 1);
  let rimDifference = 0, lift = 0, maxError = 0;
  for (let y = 16; y < 81; y++) for (let x = 16; x < 129; x++) {
    const z = sample(hard.distance, x, y);
    let expectedHard = z, expectedAA = z;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const r = Math.hypot(dx, dy), candidate = sample(hard.distance, x + dx, y + dy);
      if (r <= radius) expectedHard = Math.max(expectedHard, candidate);
      const coverage = Math.min(1, Math.max(0, radius + 0.5 - r));
      expectedAA = Math.max(expectedAA, z + coverage * (candidate - z));
    }
    const h = sample(hard.aperture, x, y), a = sample(aa.aperture, x, y);
    maxError = Math.max(maxError, Math.abs(h - expectedHard), Math.abs(a - expectedAA));
    rimDifference += Number(Math.abs(a - h) > 0.002);
    lift += Number(h > z);
  }
  expect(maxError).toBeLessThan(1e-6);
  expect(rimDifference).toBeGreaterThan(100);
  expect(lift).toBeGreaterThan(5000);
  expect(peak(hard.aperture)).toBe(peak(hard.distance));
  expect(peak(aa.aperture)).toBe(peak(aa.distance));
});

test('Shear adds seeded alternating flank displacement while leaving peaks and lowlands alone', () => {
  const generate = createPreErosion();
  const reference = generate(headlands, settings, 1);
  const variant = generate(headlands, { ...settings, shearSeed: settings.shearSeed + 1 }, 1);
  expect(variant.aperture).toBe(reference.aperture);
  expect(variant.shear.heights).not.toEqual(reference.shear.heights);
  expect(peak(reference.shear)).toBe(peak(reference.aperture));
  let cut = 0, lift = 0, peakError = 0;
  for (const [i, z] of reference.aperture.heights.entries()) {
    const delta = reference.shear.heights[i] - z;
    if (z <= 0.18 || z >= 0.97) peakError = Math.max(peakError, Math.abs(delta));
    lift += Number(delta > 0.02);
    cut += Number(delta < -0.02);
  }
  expect(peakError).toBe(0);
  expect(lift).toBeGreaterThan(140);
  expect(cut).toBeGreaterThan(140);
  const flank = Array.from({ length: 19 }, (_, j) => {
    const x = 20 + j, y = 45;
    return sample(reference.shear, x, y) - sample(reference.aperture, x, y);
  }).filter(z => Math.abs(z) > 0.002);
  expect(flank.filter((z, i) => i > 0 && z * flank[i - 1] < 0).length).toBeGreaterThanOrEqual(3);
});

test('exact and preview fields protect a one-cell winding cut and stay on the same local grid', () => {
  const w = 151, h = 92, step = 0.75;
  const mask = baseShape(3, w, h, step, origin, (px, py) => {
    const x = Math.floor(px / step), y = Math.floor(py / step);
    return x >= 4 && x < w - 4 && y >= 2 && y < h - 2 && x !== 81 + Math.floor(y / 8) % 4;
  }, []);
  const generate = createPreErosion();
  const wide = { ...settings, apertureSize: 0.19, shearStrength: 1 };
  const exact = generate(mask, wide, 44);
  const coarse = generate(mask, wide, 44, true);
  const block = interactiveFieldFactor(step);
  for (const [result, factor] of [[exact, 1], [coarse, block]] as const) {
    for (const stage of Object.values(result)) {
      expect(stage.origin).toEqual({ x: 0, y: 0 });
      expect(stage.width).toBe(Math.ceil(w / factor));
      expect(stage.heights.length).toBe(stage.width * Math.ceil(h / factor));
      expect(stage.step).toBe(step * factor);
    }
    let wetPeak = 0, wetCount = 0;
    for (let y = 0; y < Math.ceil(h / factor); y++) for (let x = 0; x < result.distance.width; x++) {
      let allDry = true;
      for (let j = 0; j < factor; j++) for (let i = 0; i < factor; i++) {
        const fx = x * factor + i, fy = y * factor + j;
        allDry &&= fx < w && fy < h && !!mask.samples[fy * w + fx];
      }
      if (allDry) continue;
      wetCount++;
      const i = y * result.distance.width + x;
      wetPeak = Math.max(wetPeak, result.distance.heights[i], result.aperture.heights[i], result.shear.heights[i]);
    }
    expect(wetCount).toBeGreaterThan(20);
    expect(wetPeak).toBe(0);
  }
  for (const x of [80, 84]) {
    expect(sample(exact.aperture, x * step, 17.5 * step)).toBe(sample(exact.distance, x * step, 17.5 * step));
  }
  for (const [x, y] of [[40.5, 37.5], [119.5, 47.5], [68.5, 51.5]]) {
    expect(Math.abs(sample(exact.distance, x * step, y * step) - sample(coarse.distance, x * step, y * step))).toBeLessThan(6);
  }
});

test('cache reuse follows the mask, resolution and effective upstream controls', () => {
  const generate = createPreErosion();
  const first = generate(headlands, settings, 32);
  const unrelated = { ...settings, showLines: false, noiseSeed: 82851, distanceAngle: 360 };
  for (const key of ['distance', 'aperture', 'shear'] as const) {
    expect(generate(headlands, unrelated, 32)[key]).toBe(first[key]);
  }
  const coarse = generate(headlands, settings, 32, true);
  expect(coarse.shear).not.toBe(first.shear);
  expect(generate(headlands, settings, 32).shear).toBe(first.shear);
  expect(generate(headlands, settings, 32, true).shear).toBe(coarse.shear);
  const moved = generate(headlands, { ...settings, shearStrength: 0.5 }, 32);
  expect(moved.distance).toBe(first.distance);
  expect(moved.aperture).toBe(first.aperture);
  expect(moved.shear).not.toBe(first.shear);
  const widened = generate(headlands, { ...settings, apertureSize: 0.12 }, 32);
  expect(widened.distance).toBe(first.distance);
  expect(widened.aperture).not.toBe(first.aperture);
  expect(widened.shear).not.toBe(moved.shear);
  const bypass = generate(headlands, { ...settings, apertureSize: 0, shearStrength: 0 }, 32);
  expect(bypass.shear).toBe(bypass.distance);
  expect(bypass.aperture).toBe(bypass.distance);
  expect(generate({ ...headlands }, settings, 32).distance).not.toBe(first.distance);
  expect(createPreErosion()(headlands, settings, 32).shear.heights).toEqual(first.shear.heights);
  expect(peak(generate(headlands, settings, 16).shear)).toBe(16);
  expect(peak(generate(headlands, settings, 0).shear)).toBe(0);
});
