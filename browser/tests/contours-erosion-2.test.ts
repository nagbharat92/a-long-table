import { expect, test } from 'vitest';
import { baseShape, type IslandMask } from '../studies/v2/contours/base-shape';
import { createErosion2, type Erosion2Settings } from '../studies/v2/contours/erosion-2';
import type { Surface } from '../studies/v2/contours/topography';

const settings: Erosion2Settings = {
  erosionDuration: 0.32, erosionDowncutting: 0.48, erosionScale: 0.38,
  erosionSediment: 0.35, erosionShape: 0.15, erosionSeed: 129547,
};
const origin = { x: -71, y: -90 };
const sum = (field: Surface) => field.heights.reduce((s, z) => s + z, 0);
const peak = (field: Surface) => field.heights.reduce((top, z) => Math.max(top, z), -Infinity);
const at = (field: Surface, x: number, y: number) => field.heights[y * field.width + x];

function raster(mask: IslandMask, z: (x: number, y: number) => number, factor = 1): Surface {
  const width = Math.ceil(mask.width / factor), height = Math.ceil(mask.height / factor);
  return { width, step: mask.step * factor, origin: { x: 0, y: 0 },
    heights: Float32Array.from({ length: width * height }, (_, i) =>
      z(i % width * factor + (factor - 1) / 2, Math.floor(i / width) * factor + (factor - 1) / 2)) };
}

const mid = 31;
const valleyMask = baseShape(settings.erosionSeed, 63, 83, 1, origin,
  (x, y) => x >= 2 && x < 61 && y >= 2 && y < 81, []);
const valley = raster(valleyMask, (x, y) => {
  if (!valleyMask.samples[y * valleyMask.width + x]) return -1;
  const floor = y < 45 ? 29 - 0.58 * y : 2.9 - 0.045 * (y - 45);
  return floor + 0.074 * Math.abs(x - mid) ** 1.55 * (y < 45 ? 1 : Math.max(0.25, 1 - 0.06 * (y - 45)));
});

test('zero duration returns the exact input and empty, same-grid diagnostics', () => {
  const bits = Uint32Array.of(0x80000000, 0x7fc01234, 0x3f800000);
  const source = { heights: new Float32Array(bits.buffer), width: 3, step: 2, origin };
  const generate = createErosion2();
  for (const interactive of [false, true]) {
    const result = generate(source, valleyMask, { ...settings, erosionDuration: 0 }, interactive);
    expect(result.surface).toBe(source);
    expect([...new Uint32Array(result.surface.heights.buffer)]).toEqual([0x80000000, 0x7fc01234, 0x3f800000]);
    for (const field of [result.flow, result.wear, result.deposits]) {
      expect(field).toEqual({ ...source, heights: new Float32Array(3) });
      expect(field.origin).toBe(origin);
    }
  }
});

test('each tier is independently deterministic, caches identical inputs, and reuses no stale paint', () => {
  const original = valley.heights.slice();
  const generate = createErosion2();
  const full = generate(valley, valleyMask, settings);
  const preview = generate(valley, valleyMask, settings, true);
  expect(preview.surface.heights).not.toEqual(full.surface.heights);
  for (const [result, interactive] of [[full, false], [preview, true]] as const) {
    expect(generate(valley, valleyMask, { ...settings }, interactive)).toBe(result);
    expect(createErosion2()(valley, valleyMask, settings, interactive)).toEqual(result);
    const reseeded = generate(valley, valleyMask, { ...settings, erosionSeed: settings.erosionSeed + 1 }, interactive);
    expect(reseeded.flow.heights).not.toEqual(result.flow.heights);
    expect(reseeded.surface.heights).not.toEqual(result.surface.heights);
  }
  const paint = new Uint8Array(valley.heights.length).fill(1);
  expect(generate(valley, valleyMask, settings, false, paint).surface).toBe(valley);
  expect(valley.heights).toEqual(original);
});

test('default storms cut a connected descending run, fill the lower fan, and do not create sediment', () => {
  const generate = createErosion2();
  const result = generate(valley, valleyMask, settings);
  for (let y = 8; y <= 25; y++) {
    expect(at(valley, mid, y)).toBeLessThan(at(valley, mid, y - 1));
    expect(at(result.flow, mid, y)).toBeGreaterThan(at(result.flow, mid, y - 1));
    expect(at(result.wear, mid, y)).toBeGreaterThan(0.02);
  }
  expect(at(result.flow, mid, 56)).toBeGreaterThan(20 * at(result.flow, mid, 25));
  for (let y = 55; y <= 69; y++) expect(at(result.deposits, mid, y)).toBeGreaterThan(0.04);
  for (const [i, z] of result.surface.heights.entries()) {
    const net = result.deposits.heights[i] - result.wear.heights[i];
    expect(Math.abs(net - (z - valley.heights[i]))).toBeLessThan(1e-6);
  }
  const cut = sum(result.wear), settle = sum(result.deposits);
  expect(settle).toBeGreaterThan(0.5 * cut);
  expect(settle).toBeLessThan(cut); // Residual has drained out or is still suspended.
  expect(peak(result.wear)).toBeGreaterThan(0.25);
  expect(peak(result.wear)).toBeLessThan(0.5);
  expect(peak(result.deposits)).toBeLessThan(1);

  const stronger = generate(valley, valleyMask, { ...settings, erosionDowncutting: 1 });
  const longer = generate(valley, valleyMask, { ...settings, erosionDuration: 0.8 });
  const dryRun = generate(valley, valleyMask, { ...settings, erosionDowncutting: 0 });
  expect(peak(stronger.wear)).toBeGreaterThan(peak(result.wear));
  expect(sum(longer.wear)).toBeGreaterThan(cut);
  expect(dryRun.surface).toBe(valley);
  expect(peak(dryRun.flow)).toBeGreaterThan(1);
});

test('scale broadens actual wear away from the drainage centerline', () => {
  const generate = createErosion2();
  const narrow = generate(valley, valleyMask, { ...settings, erosionScale: 0.02, erosionSediment: 0 });
  const wide = generate(valley, valleyMask, { ...settings, erosionScale: 0.95, erosionSediment: 0 });
  const bankWear = (field: Surface) => {
    let wear = 0;
    for (let y = 16; y < 42; y++) for (let x = mid - 9; x <= mid + 9; x++) {
      if (Math.abs(x - mid) >= 2) wear += at(field, x, y);
    }
    return wear;
  };
  expect(bankWear(wide.wear)).toBeGreaterThan(2 * bankWear(narrow.wear));
  expect(sum(wide.deposits)).toBe(0);
});

test('default shape pins both summits, preserves their hierarchy, and creates no new local maxima', () => {
  const tips = [[20, 33], [47, 49]] as const;
  const source = raster(valleyMask, (x, y) => Math.max(2,
    40 - 1.55 * Math.hypot(x - tips[0][0], y - tips[0][1]),
    32 - 1.45 * Math.hypot(x - tips[1][0], y - tips[1][1])));
  const generate = createErosion2();
  const strictMaxima = (field: Surface) => {
    const maxima: number[] = [];
    for (let y = 1; y < valleyMask.height - 1; y++) for (let x = 1; x < field.width - 1; x++) {
      let higher = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy) higher &&= at(field, x, y) > at(field, x + dx, y + dy);
      }
      if (higher) maxima.push(y * field.width + x);
    }
    return maxima;
  };
  const result = generate(source, valleyMask, settings);
  for (const [x, y] of tips) expect(at(result.surface, x, y)).toBe(at(source, x, y));
  expect(strictMaxima(result.surface)).toEqual(strictMaxima(source));
  expect(peak(result.surface)).toBe(40);
  const reshaped = generate(source, valleyMask, { ...settings, erosionShape: 1 });
  for (const [x, y] of tips) expect(at(reshaped.surface, x, y)).toBeLessThan(at(source, x, y));

  const ledge = raster(valleyMask, (x, y) => {
    if (x === mid && y === 22) return 10;
    if (x === mid && y === 21) return 10.02;
    if (Math.abs(x - mid) <= 1 && Math.abs(y - 22) <= 1) return 8;
    return at(valley, x, y);
  });
  const paint = new Uint8Array(ledge.heights.length);
  paint[22 * ledge.width + mid] = 1;
  const pinned = generate(ledge, valleyMask, settings, false, paint);
  expect(at(pinned.surface, mid, 22)).toBe(10);
  expect(at(pinned.surface, mid, 21)).toBeGreaterThan(10);
});

test('water, the two-unit coast strip and painted beaches survive in both native and coarse grids', () => {
  const step = 0.75, w = 103, h = 79;
  const mask = baseShape(2, w, h, step, origin, (mx, my) => {
    const x = Math.floor(mx / step), y = Math.floor(my / step);
    return x >= 3 && x < w - 3 && y >= 2 && y < h - 2 && x !== 49 + Math.floor(y / 8) % 4;
  }, []);
  const paint = new Uint8Array(w * h);
  for (let y = 15; y < 48; y++) paint[y * w + 23 + y % 4] = 1;
  const protectedFine = (x: number, y: number) => {
    if (paint[y * w + x]) return true;
    const reach = Math.floor(2 / step + 0.5);
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h
        || !mask.samples[(y + dy) * w + x + dx]) return true;
    }
    return false;
  };
  for (const [factor, interactive] of [[1, false], [1, true], [4, true]] as const) {
    const source = raster(mask, (x, y) => 57 - 0.6 * y + 0.13 * x, factor);
    const result = createErosion2()(source, mask, { ...settings, erosionScale: 1 }, interactive, paint);
    for (const field of Object.values(result)) {
      expect(field.width).toBe(source.width);
      expect(field.step).toBe(source.step);
      expect(field.origin).toBe(source.origin);
      expect(field.heights.length).toBe(source.heights.length);
    }
    let untouched = 0, altered = 0;
    for (let y = 0, i = 0; y < source.heights.length / source.width; y++) for (let x = 0; x < source.width; x++, i++) {
      let protect = false;
      for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) {
        protect ||= protectedFine(x * factor + dx, y * factor + dy);
      }
      if (protect) {
        expect(result.surface.heights[i]).toBe(source.heights[i]);
        expect(result.flow.heights[i] + result.wear.heights[i] + result.deposits.heights[i]).toBe(0);
        untouched++;
      } else {
        altered += Number(Math.abs(result.surface.heights[i] - source.heights[i]) > 0.005);
      }
    }
    expect(untouched).toBeGreaterThan(30);
    expect(altered).toBeGreaterThan(30);
    const worldSource = { ...source, origin };
    const worldResult = createErosion2()(worldSource, mask, { ...settings, erosionScale: 1 }, interactive, paint);
    expect(worldResult.surface.origin).toBe(origin);
    expect(worldResult.surface.heights).toEqual(result.surface.heights);
  }
});

test('an arbitrarily steep opposite bank cannot send runoff, wear, or sediment across a one-cell channel', () => {
  const w = 65, h = 61, cut = 32;
  const mask = baseShape(3, w, h, 1, origin, x => Math.floor(x) !== cut, []);
  const generate = createErosion2();
  const run = (scale: number, factor: number) => generate(raster(mask, (x, y) => x < cut
    ? scale * (w - x) - 0.2 * y : 10 - 0.12 * y + 0.1 * (x - cut), factor),
  mask, { ...settings, erosionDuration: 0.6, erosionScale: 1 }, factor > 1);
  for (const factor of [1, 3]) {
    const low = run(0, factor), high = run(2, factor);
    for (const name of ['surface', 'flow', 'wear', 'deposits'] as const) {
      const { width, heights } = low[name];
      for (let row = 0; row < heights.length / width; row++) {
        const from = row * width + Math.ceil((cut + 1) / factor);
        const to = (row + 1) * width;
        expect(heights.slice(from, to)).toEqual(high[name].heights.slice(from, to));
      }
    }
  }
});
