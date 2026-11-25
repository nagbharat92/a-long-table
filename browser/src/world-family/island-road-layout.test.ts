import { describe, expect, it } from 'vitest';
import type { Point } from './core/contracts';
import { crossesItself, curveRoad, fitRoadBends, joinRoad, roadLength, roundRoadCorners, type SharedRoad } from './render/island-road-layout';

const clear = () => true;
const point = (x: number, y: number): Point => ({ x, y });
const side = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
function crossings(a: readonly Point[], b: readonly Point[]): number {
  let count = 0;
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) {
    if (side(a[i - 1], a[i], b[j - 1]) * side(a[i - 1], a[i], b[j]) < -1e-7
      && side(b[j - 1], b[j], a[i - 1]) * side(b[j - 1], b[j], a[i]) < -1e-7) count++;
  }
  return count;
}

describe('shared road layout', () => {
  it('reserves adjoining leg length for true circular gully turns instead of tiny corner rounds', () => {
    const raw = [point(0, 0), point(0, 14), point(0, 20), point(6, 20), point(14, 20), point(30, 20)];
    const before = structuredClone(raw), road = fitRoadBends(raw, 4, clear)!;
    expect(road[0]).toEqual(raw[0]);
    expect(road.at(-1)).toEqual(raw.at(-1));
    expect(road.some(p => Math.hypot(p.x, p.y - 8) < 1e-7)).toBe(true);
    expect(road.some(p => Math.hypot(p.x - 12, p.y - 20) < 1e-7)).toBe(true);
    expect(road).not.toContainEqual(point(0, 20));
    for (const p of road.slice(1, -1)) expect(Math.hypot(p.x - 12, p.y - 8)).toBeCloseTo(12, 6);
    expect(raw).toEqual(before);
  });

  it('budgets both turns on a short shared leg without overlaps or radii below two road widths', () => {
    const road = fitRoadBends([point(0, 0), point(0, 20), point(16, 20), point(16, 40)], 4, clear)!;
    expect(road).toBeDefined();
    expect(crossesItself(road)).toBe(false);
    expect(road.some(p => Math.hypot(p.x - 8, p.y - 20) < 1e-7)).toBe(true);
    for (let i = 1; i < road.length - 1; i++) {
      const a = road[i - 1], b = road[i], c = road[i + 1];
      const cross = Math.abs(side(a, b, c));
      if (cross < 1e-8) continue;
      const radius = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y)
        * Math.hypot(c.x - a.x, c.y - a.y) / (2 * cross);
      expect(radius).toBeGreaterThanOrEqual(8 - 1e-6);
    }
  });

  it('rejects insufficient turning room rather than quietly reverting to an elbow', () => {
    expect(fitRoadBends([point(0, 0), point(0, 6), point(6, 6)], 4, clear)).toBeUndefined();
    expect(fitRoadBends([point(0, 0), point(0, 20), point(20, 20)], 4, () => false)).toBeUndefined();
  });

  it('rounds a short approach elbow while retaining its incoming and outgoing tangents', () => {
    const route = [point(0, 0), point(0, 20), point(20, 20)];
    const rounded = roundRoadCorners(route, 4, clear);
    expect(rounded[0]).toEqual(route[0]);
    expect(rounded.at(-1)).toEqual(route.at(-1));
    expect(rounded).not.toContainEqual(route[1]);
    expect(rounded[1].x).toBe(0);
    expect(rounded.at(-2)!.y).toBe(20);
    for (let i = 1; i < rounded.length - 1; i++) {
      const a = rounded[i - 1], b = rounded[i], c = rounded[i + 1];
      const lengths = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);
      expect(((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / lengths).toBeGreaterThan(0.95);
    }
    expect(roundRoadCorners(route, 4, () => false)).toEqual(route);
  });

  it('absorbs a crossing into the first road even when the assigned commons entrances differ', () => {
    const trunk: SharedRoad = { points: [point(0, 0), point(100, 0)], commonsEntrance: point(100, 0) };
    const route = [point(30, 60), point(30, -40), point(100, -10)];
    const joined = joinRoad(route, route.at(-1)!, [trunk], 4, clear, () => 100);
    expect(joined.commonsEntrance).toEqual(trunk.commonsEntrance);
    expect(joined.points[0]).toEqual(route[0]);
    expect(joined.points.at(-1)).toEqual(trunk.points.at(-1));
    expect(joined.points.some(p => p.y < -1e-7)).toBe(false);
    expect(crossings(joined.points, trunk.points)).toBe(0);
    expect(crossesItself(joined.points)).toBe(false);
  });

  it('merges nearby aligned approaches upstream and never splits the shared suffix', () => {
    const trunk: SharedRoad = {
      points: [point(0, 0), point(40, 0), point(80, 0), point(120, 0)], commonsEntrance: point(120, 0),
    };
    const route = [point(0, 20), point(40, 20), point(100, 0), point(120, 0)];
    const joined = joinRoad(route, route.at(-1)!, [trunk], 4, clear, () => 100);
    const firstShared = joined.points.find(p => p.y === 0);
    expect(firstShared!.x).toBeLessThan(96);
    expect(joined.points.slice(joined.points.indexOf(firstShared!)).every(p => p.y === 0)).toBe(true);
    expect(joined.commonsEntrance).toEqual(trunk.commonsEntrance);
    expect(crossings(joined.points, trunk.points)).toBe(0);
    expect(crossesItself(joined.points)).toBe(false);
  });

  it('does not pull a nearby road through blocked terrain', () => {
    const trunk: SharedRoad = { points: [point(0, 0), point(120, 0)], commonsEntrance: point(120, 0) };
    const route = [point(0, 20), point(120, 20)];
    expect(joinRoad(route, route[1], [trunk], 4, () => false, () => 0).points).toEqual(route);
  });

  it('joins the first encountered branch rather than crossing it to reach a later trunk', () => {
    const root: SharedRoad = { points: [point(0, 0), point(120, 0)], commonsEntrance: point(120, 0) };
    const branch: SharedRoad = {
      points: [point(0, 40), point(70, 40), point(100, 0), point(120, 0)], commonsEntrance: root.commonsEntrance,
    };
    const route = [point(30, 100), point(30, -20), point(120, -10)];
    const joined = joinRoad(route, route.at(-1)!, [root, branch], 4, clear, () => 100);
    expect(joined.points[0]).toEqual(route[0]);
    expect(joined.points.at(-1)).toEqual(root.commonsEntrance);
    expect(joined.points.some(p => p.x === 70 && p.y === 40)).toBe(true);
    expect(crossings(joined.points, branch.points)).toBe(0);
    expect(crossings(joined.points, root.points)).toBe(0);
    expect(crossesItself(joined.points)).toBe(false);
  });

  it('gives a long open route a broad bow within the detour budget, not repeated wiggles', () => {
    const route = [point(0, 0), point(60, 0), point(120, 0)];
    const curved = curveRoad(route, 4, () => 100, clear);
    expect(Math.max(...curved.map(p => Math.abs(p.y)))).toBeGreaterThanOrEqual(14);
    expect(roadLength(curved)).toBeGreaterThan(roadLength(route));
    expect(roadLength(curved)).toBeLessThanOrEqual(roadLength(route) * 1.25);
    expect(curved[0]).toEqual(route[0]);
    expect(curved.at(-1)).toEqual(route.at(-1));
    expect(curved.every(p => p.y >= 0)).toBe(true);
    expect(crossesItself(curved)).toBe(false);
    expect(curveRoad(route, 4, () => 100, clear)).toEqual(curved);
  });

  it('keeps short roads direct and bows only into a clear corridor', () => {
    const short = [point(0, 0), point(24, 0)];
    expect(curveRoad(short, 4, () => 100, clear)).toEqual(short);
    const route = [point(0, 0), point(120, 0)];
    const curved = curveRoad(route, 4, p => 20 - Math.abs(p.y),
      (a, b) => [a, b].every(p => p.y >= -8 && p.y <= 1));
    expect(curved.every(p => p.y >= -8 && p.y <= 1)).toBe(true);
  });

  it('rounds long corridor turns without cutting across their blocked inside corner', () => {
    const route = [point(0, 0), point(0, 80), point(80, 80)];
    const allowed = (a: Point, b: Point) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
      return Array.from({ length: steps + 1 }, (_, step) => {
        const x = a.x + (b.x - a.x) * step / steps, y = a.y + (b.y - a.y) * step / steps;
        return x <= 16 || y >= 64;
      }).every(Boolean);
    };
    const curved = curveRoad(route, 4, () => 12, allowed);
    for (let i = 1; i < curved.length - 1; i++) {
      const a = curved[i - 1], b = curved[i], c = curved[i + 1];
      const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      expect(dot / (Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y))).toBeGreaterThan(0.85);
    }
    expect(curved.slice(1).every((p, i) => allowed(curved[i], p))).toBe(true);
    expect(crossesItself(curved)).toBe(false);
    expect(roadLength(curved)).toBeLessThanOrEqual(roadLength(route) * 1.25);
  });
});
