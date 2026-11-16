import { describe, expect, it } from 'vitest';
import { beachRoadNormal, beachRoadProfile, beachRoadRadius, beachRoadSand, createBeachRoadMouth, visitBeachRoadMouth } from './render/island-road-beach';

describe('beach road mouths', () => {
  const width = 4;
  const boundary = { x: 20, y: 20 };
  const outward = { x: 1, y: 0 };
  const mouth = createBeachRoadMouth({ x: 10, y: 20 }, { x: 6, y: 22 }, boundary, outward,
    width, (x, y) => x >= 20 && x < 30 && y > 10 && y < 30);

  it('uses the sand boundary normal rather than the beach midpoint', () => {
    expect(beachRoadNormal(boundary, (x) => x >= 20)).toEqual(outward);
    expect(beachRoadNormal(boundary, () => false)).toBeUndefined();
  });

  it('curves out of the land route and meets the sand nearly perpendicular', () => {
    expect(mouth.points[0]).toEqual({ x: 10, y: 20 });
    const first = mouth.points[1], start = mouth.points[0];
    expect(first.x).toBeGreaterThan(start.x);
    expect(first.y).toBeLessThan(start.y);
    const index = mouth.points.findIndex(point => point.x === boundary.x && point.y === boundary.y);
    const before = mouth.points[index - 1];
    expect(Math.abs(before.y - boundary.y)).toBeLessThan(0.1);
    expect(mouth.sandLength).toBe(8);
  });

  it('widens with concave fillets tangent to the road and beach instead of a small flare', () => {
    expect(beachRoadProfile(mouth, 0, 0, width)).toBe(1);
    expect(beachRoadRadius(0, width)).toBe(10);
    expect(beachRoadRadius(8, width)).toBe(2);
    expect(beachRoadRadius(20, width)).toBe(2);
    expect(beachRoadRadius(7.9, width) - beachRoadRadius(8, width)).toBeLessThan(0.001);
    expect(beachRoadRadius(0, width) - beachRoadRadius(0.1, width)).toBeGreaterThan(1);
    expect(beachRoadProfile(mouth, mouth.inlandLength - 1, 5, width)).toBe(1);
    expect(beachRoadProfile(mouth, 0, width / 2, width)).toBe(0);
    expect(beachRoadProfile(mouth, mouth.inlandLength + 0.5, 0, width)).toBe(0);
  });

  it('carries beach sand inland, farther along the edges than the road center', () => {
    expect(beachRoadSand(1, 0, width)).toBe(1);
    expect(beachRoadSand(1, 1, width)).toBe(1);
    expect(beachRoadSand(9, 0, width)).toBe(0.5);
    expect(beachRoadSand(9, 1, width)).toBeGreaterThan(0.5);
    expect(beachRoadSand(17, 0, width)).toBe(0);
    expect(beachRoadSand(17, 1, width)).toBeGreaterThan(0);
    expect(beachRoadSand(22, 1, width)).toBe(0);
    expect(beachRoadSand(9, 1, width, 1)).not.toBe(beachRoadSand(9, 1, width, -1));
  });

  it('stops its extension at wet sand rather than crossing it', () => {
    const short = createBeachRoadMouth({ x: 10, y: 20 }, { x: 6, y: 20 }, boundary, outward,
      width, x => x >= 20 && x < 23);
    expect(short.sandLength).toBe(2.5);
    expect(short.points.at(-1)).toEqual({ x: 22.5, y: 20 });
  });

  it('checks both widened shoulders, not only the supported centerline', () => {
    const straight = createBeachRoadMouth({ x: 12, y: 20 }, { x: 4, y: 20 }, boundary, outward,
      width, x => x >= 20);
    const inlandAt = (x: number) => Math.max(0, 20 - x);
    expect(straight.points.every(point => Math.abs(point.y - 20) < 1e-7)).toBe(true);
    expect(visitBeachRoadMouth(straight, width, inlandAt, () => true)).toBe(true);
    expect(visitBeachRoadMouth(straight, width, inlandAt,
      (x, y) => !(x === 18 && y === 24))).toBe(false);
  });
});
