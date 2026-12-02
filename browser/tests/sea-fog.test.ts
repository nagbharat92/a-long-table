import { expect, test } from 'vitest';
import { fitSeaFogView, persistSeaFog, readSeaFog, seaFogGroup } from '../src/texture-study/lowlands/sea-fog';

test('Base Shapes uses the chosen Custom fog by default and can save the clear view', () => {
  const params = new URLSearchParams('seed=902479');
  const chosen = readSeaFog(params);
  expect(chosen).toEqual({ mode: 'custom', haze: 40, reach: 88, mist: 22 });
  persistSeaFog(params, { ...chosen, mode: 'off' });
  expect(params.get('seaFog')).toBe('off');
  expect(readSeaFog(params)).toEqual({ ...chosen, mode: 'off' });
  persistSeaFog(params, chosen);
  expect(params.toString()).toBe('seed=902479');
  expect(readSeaFog(new URLSearchParams('seaFog=0')).mode).toBe('off');
});

test('fog links preserve custom settings independently of the visible preset', () => {
  const params = new URLSearchParams('seed=902479&seaFog=2');
  const original = readSeaFog(params);
  expect(original).toEqual({ mode: 'custom', haze: 100, reach: 50, mist: 100 });
  const tuned = { ...original, haze: 23, reach: 72, mist: 0 };
  for (const mode of ['reference', 'off', 'custom'] as const) {
    persistSeaFog(params, { ...tuned, mode });
    expect(readSeaFog(params)).toEqual({ ...tuned, mode });
    expect(params.get('seed')).toBe('902479');
  }
  expect(readSeaFog(new URLSearchParams('seaFog=1')).mode).toBe('reference');
  expect(() => readSeaFog(new URLSearchParams('seaFogHaze=101'))).toThrow('Invalid seaFogHaze');
});

test('the clear aperture encloses the main island and detached land', () => {
  const width = 60, height = 50, grid = 2, min = -32;
  const land = [[5, 6], [8, 19], [22, 8], [56, 46]];
  const samples = new Uint8Array(width * height * 4);
  for (const [x, y] of land) samples[4 * (y * width + x)] = 255;
  const [cx, cy, rx, ry] = seaFogGroup(samples, width, height, grid, min);
  for (const [x, y] of land) {
    expect(Math.hypot((min + (x + 0.5) * grid - cx) / rx, (min + (y + 0.5) * grid - cy) / ry)).toBeLessThan(1);
  }
  expect(cx).toBe(min + (5 + 56 + 1) / 2 * grid);
});

test('a panned fog viewport covers its frame and bleed on a bounded projected grid', () => {
  const scene = { width: 1002, height: 582 }, frame = { width: 3100, height: 890 };
  const pan = { x: 65, y: -140 }, bleed = { x: 110, y: 0 }, scale = 1.23;
  const fit = fitSeaFogView(scene, frame, pan, scale, bleed);
  expect(fit.view.stride).toBeGreaterThan(1);
  expect(fit.view.width * fit.view.height).toBeLessThan(2_000_000);
  expect(fit.left).toBeLessThanOrEqual(0);
  expect(fit.top).toBeLessThanOrEqual(0);
  expect(fit.left + fit.view.width * fit.scale).toBeGreaterThanOrEqual(frame.width + bleed.x);
  expect(fit.top + fit.view.height * fit.scale).toBeGreaterThanOrEqual(frame.height);
  expect(fit.left + (scene.width / 2 - fit.view.x) * scale).toBeCloseTo(frame.width / 2 + pan.x);
  expect(fit.top + (scene.height / 2 - fit.view.y) * scale).toBeCloseTo(frame.height / 2 + pan.y);
});
