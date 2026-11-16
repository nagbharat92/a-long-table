import { describe, expect, it } from 'vitest';
import { pixelMaskDistances } from './render/pixel-mask';

describe('bounded pixel-mask distances', () => {
  it('measures axial and diagonal distances in both sweep directions without modifying its source', () => {
    const source = new Uint8Array(9 * 9);
    source[4 * 9 + 4] = 1;
    const before = source.slice(), distances = pixelMaskDistances(9, 9, source, 3);
    expect(source).toEqual(before);
    expect(distances[4 * 9 + 4]).toBe(0);
    for (const sign of [-1, 1]) {
      expect(distances[4 * 9 + 4 + sign * 2]).toBe(2);
      expect(distances[(4 + sign * 2) * 9 + 4]).toBe(2);
      expect(distances[(4 + sign) * 9 + 4 + sign]).toBeCloseTo(Math.SQRT2);
    }
    expect(distances[0]).toBe(3);
    expect([...pixelMaskDistances(2, 2, new Uint8Array(4), 3)]).toEqual([3, 3, 3, 3]);
  });

  it('rejects malformed, oversized and non-binary grids or unbounded reach', () => {
    for (const [width, height, mask, reach] of [
      [0, 1, new Uint8Array(), 3],
      [1.5, 2, new Uint8Array(3), 3],
      [2049, 2048, new Uint8Array(), 3],
      [2, 2, new Uint8Array(3), 3],
      [2, 2, new Uint8Array([0, 0, 0, 2]), 3],
      [2, 2, new Uint8Array(4), 0],
      [2, 2, new Uint8Array(4), Infinity],
    ] as const) {
      expect(() => pixelMaskDistances(width, height, mask, reach)).toThrow('bounded binary pixel grid');
    }
  });
});
