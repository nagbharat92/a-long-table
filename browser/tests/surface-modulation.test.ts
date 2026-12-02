import { describe, expect, it } from 'vitest';
import { colourMatrix, colourSpans, DEFAULT_SURFACE, modulatePixels, shuffleColour, tileColour } from '../src/surface-lab/modulation';

const grid = Array.from({ length: 49 }, (_, k) => ({ i: k % 7 - 3, j: Math.floor(k / 7) - 3 }));

describe('Surface Lab colour modulation', () => {
  it('uses stable independent signed strengths and changes distribution with the seed', () => {
    const settings = { ...DEFAULT_SURFACE, brightness: 30, saturation: 30, hue: 15 };
    const sample = grid.map(address => tileColour(address, settings));
    expect(grid.slice().reverse().map(address => tileColour(address, settings))).toEqual(sample.slice().reverse());
    expect(new Set(sample.map(tile => tile.brightness)).size).toBe(49);
    for (const [axis, limit] of [['brightness', 30], ['saturation', 30], ['hue', 15]] as const) {
      const values = sample.map(tile => tile[axis]);
      expect(Math.min(...values)).toBeGreaterThanOrEqual(-limit);
      expect(Math.max(...values)).toBeLessThanOrEqual(limit);
      expect(Math.min(...values)).toBeLessThan(0);
      expect(Math.max(...values)).toBeGreaterThan(0);
      const isolated = { ...settings, brightness: 0, saturation: 0, hue: 0, [axis]: limit };
      expect(grid.map(address => tileColour(address, isolated)[axis])).toEqual(values);
    }
    expect(grid.map(address => tileColour(address, { ...settings, seed: settings.seed + 1 }))).not.toEqual(sample);
  });

  it('multiplies brightness and modulates coloured pixels without changing source, alpha or background', () => {
    const source = new Uint8ClampedArray([60, 120, 80, 128, 60, 120, 80, 250, 1, 2, 3, 0]);
    const dest = new Uint8ClampedArray(source.length);
    const spans = colourSpans(new Int32Array([0, 1, -1]), [0, 0]);
    expect([...spans]).toEqual([0, 8, 0]);
    const draw = (brightness: number, saturation: number, hue: number) => {
      modulatePixels(source, dest, spans, [colourMatrix({ brightness, saturation, hue })]);
      return [...dest];
    };
    expect(draw(0, 0, 0)).toEqual([...source]);
    expect(draw(20, 0, 0)).toEqual([72, 144, 96, 128, 72, 144, 96, 250, 1, 2, 3, 0]);
    const transformed = [draw(0, 30, 0), draw(0, 0, 15), draw(20, 30, 15)];
    expect(new Set(transformed.map(pixels => pixels.slice(0, 3).join(','))).size).toBe(3);
    for (const pixels of transformed) {
      expect(pixels.slice(4, 7)).toEqual(pixels.slice(0, 3));
      expect(pixels.slice(7)).toEqual([250, 1, 2, 3, 0]);
      expect(pixels[3]).toBe(128);
    }
    expect([...source]).toEqual([60, 120, 80, 128, 60, 120, 80, 250, 1, 2, 3, 0]);
  });

  it('rerolls every colour strength deterministically within the exploratory ranges', () => {
    let settings = { ...DEFAULT_SURFACE };
    for (let seed = 0; seed < 100; seed++) {
      const next = shuffleColour(settings, seed);
      expect(shuffleColour(settings, seed)).toEqual(next);
      for (const [key, min, max] of [['brightness', 5, 22], ['saturation', 0, 18], ['hue', 0, 8]] as const) {
        expect(next[key]).not.toBe(settings[key]);
        expect(Number.isInteger(next[key])).toBe(true);
        expect(next[key]).toBeGreaterThanOrEqual(min);
        expect(next[key]).toBeLessThanOrEqual(max);
      }
      expect(next).toMatchObject({ enabled: settings.enabled, seed: settings.seed });
      settings = next;
    }
  });
});
