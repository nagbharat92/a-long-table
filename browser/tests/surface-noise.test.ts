import { describe, expect, it } from 'vitest';
import { SQUARE_SIDE } from '../src/geometry-lab/geometry';
import { buildNoiseAtlas, noiseDefaults, noiseMask, noiseTypes, shuffleNoise, type NoiseType } from '../src/surface-lab/noise';
import { colourMatrix, DEFAULT_SURFACE } from '../src/surface-lab/modulation';
import { paintNoise, projectNoiseMask, worldColourMatrices } from '../src/surface-lab/noise-render';

const addresses = [{ i: 0, j: 0 }, { i: 1, j: 0 }];

describe('surface noise', () => {
  it.each(Object.keys(noiseTypes) as NoiseType[])('samples %s reproducibly and shapes a normalized mask', type => {
    const config = { ...noiseDefaults('world'), type, frequency: .5 };
    const points = Array.from({ length: 60 }, (_, i) => [i * .27 - 4, i * -.061 + 2] as const);
    const sample = (settings: typeof config) => points.map(([x, y]) => noiseMask(settings)(x, y));
    const expected = sample(config);
    expect(sample(config)).toEqual(expected);
    expect(sample({ ...config, seed: config.seed + 1 })).not.toEqual(expected);
    expect(new Set(expected).size).toBeGreaterThan(10);
    const inverted = sample({ ...config, invert: true });
    const biased = sample({ ...config, bias: .25 });
    for (const [i, value] of expected.entries()) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      expect(inverted[i]).toBeCloseTo(1 - value, 12);
      expect(biased[i]).toBeGreaterThanOrEqual(value);
    }
  });

  it('uses one continuous world field and independent local tile fields', () => {
    const settings = { ...noiseDefaults('tile'), frequency: 1 };
    const world = buildNoiseAtlas('world', settings, addresses, 32);
    const tile = buildNoiseAtlas('tile', settings, addresses, 32);
    const halfway = 16;
    const sharedX = SQUARE_SIDE / 2;
    expect(world.samples[halfway * world.size + 32]).toBe(Math.round(255 * noiseMask(settings)(sharedX, 0)));
    const left = tile.samples.slice(0, tile.size ** 2);
    const right = tile.samples.slice(tile.size ** 2);
    expect(new Set(left).size).toBeGreaterThan(20);
    expect(left).not.toEqual(right);
    const request = {
      frame: { width: 2, height: 1, origin: { x: 1 - sharedX * 1000, y: .5 }, pixelsPerUnit: 1000 },
      yaw: 0, elevation: 90, verticalRatio: 1,
    };
    const mask = projectNoiseMask(world, Uint32Array.of(0, 4, 0, 4, 8, 1), addresses, request);
    expect(Math.abs(mask[0] - world.samples[halfway * world.size + 32])).toBeLessThanOrEqual(1);
    expect(Math.abs(mask[0] - mask[1])).toBeLessThanOrEqual(1);
  });

  it('uses the exact preview mask for colour, leaves side RGBA intact, and keeps shuffles reproducible', () => {
    const source = Uint8ClampedArray.of(50, 100, 150, 128, 50, 100, 150, 64, 50, 100, 150, 255);
    const dest = new Uint8ClampedArray(source.length);
    const tops = Uint32Array.of(0, 8, 0);
    const mask = Uint8Array.of(0, 255, 0);
    paintNoise(source, dest, tops, mask, 'tile', true, []);
    expect([...dest]).toEqual([0, 0, 0, 128, 255, 255, 255, 64, 50, 100, 150, 255]);
    paintNoise(source, dest, tops, mask, 'tile', false, [colourMatrix({ brightness: 20, hue: 0, saturation: 0 })]);
    expect([...dest]).toEqual([50, 100, 150, 128, 60, 120, 180, 64, 50, 100, 150, 255]);
    paintNoise(source, dest, tops, mask, 'world', false, worldColourMatrices({ ...DEFAULT_SURFACE, brightness: 20, hue: 0, saturation: 0 }));
    expect([...dest]).toEqual([40, 80, 120, 128, 60, 120, 180, 64, 50, 100, 150, 255]);
    const settings = noiseDefaults('world');
    const shuffled = shuffleNoise(settings, 42);
    expect(shuffled).not.toEqual(settings);
    expect(shuffled.type).not.toBe(settings.type);
    expect(shuffled.seed).toBe(settings.seed);
    expect(shuffleNoise(settings, 42)).toEqual(shuffled);
  });
});
