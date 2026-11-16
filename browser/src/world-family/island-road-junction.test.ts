import { describe, expect, it } from 'vitest';
import { roundBeachRoadJunctions } from './render/island-road-junction';

describe('unified beach-road outlines', () => {
  it('fills a small grass wedge between touching approaches without changing the beach or distant grass', () => {
    const width = 64, height = 64, road = new Uint8Array(width * height), sand = new Uint8Array(road.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (y >= 40) sand[y * width + x] = 1;
      if (y < 40 && (x >= 28 && x < 32 || y >= 35 && x >= 31 && x < 37)) road[y * width + x] = 255;
    }
    const before = road.slice(), beachBefore = sand.slice();
    roundBeachRoadJunctions(width, height, road, sand, (x, y) => x > 0 && x < 63 && y > 0 && y < 40,
      [{ x: 30, y: 40 }], 4);
    expect(road[39 * width + 34]).toBe(255);
    expect(road[20 * width + 45]).toBe(0);
    expect(sand).toEqual(beachBefore);
    expect(road.every((value, i) => value >= before[i])).toBe(true);
    expect(road.every((value, i) => !sand[i] || value === 0)).toBe(true);
  });

  it('does not add coverage when the surrounding terrain is protected', () => {
    const width = 48, height = 48, road = new Uint8Array(width * height), sand = new Uint8Array(road.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (y >= 30) sand[y * width + x] = 1;
      if (x >= 20 && x < 24 && y < 30) road[y * width + x] = 255;
    }
    const before = road.slice();
    roundBeachRoadJunctions(width, height, road, sand, () => false, [{ x: 22, y: 30 }], 4);
    expect(road).toEqual(before);
  });
});
