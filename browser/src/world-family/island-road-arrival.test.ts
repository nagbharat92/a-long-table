import { describe, expect, it } from 'vitest';
import type { Point } from './core/contracts';
import { generateIslandLandform } from './core/island-landform';
import { createIslandSurface } from './render/island-surface';
import { fitRoadArrival } from './render/island-road-layout';
import { planIslandRoadArrival, UPLAND_ARRIVAL_CLEARANCE_WIDTHS } from './render/island-road-arrival';

function expectBroadBends(points: readonly Point[], minimum: number) {
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const cross = Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
    if (cross < 1e-8) continue;
    const radius = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y)
      * Math.hypot(c.x - a.x, c.y - a.y) / (2 * cross);
    expect(radius, `tight bend at ${JSON.stringify(b)}`).toBeGreaterThanOrEqual(minimum - 1e-5);
  }
}

function fixture(narrow = false) {
  const width = 96, height = 96;
  const depth = new Float64Array(width * height).fill(-Infinity), levels = new Int8Array(width * height).fill(-1);
  for (let y = 8; y < 88; y++) for (let x = narrow ? 34 : 8; x < (narrow ? 48 : 88); x++) {
    const i = y * width + x;
    const higher = !narrow && x >= 28 && x < 52 && y >= 20 && y < 44;
    depth[i] = higher ? 24 : 8;
    levels[i] = higher ? 2 : 1;
  }
  const summit = { x: 40, y: 60 }, outward = { x: 0, y: -1 };
  const raster = { depth, levels };
  const plan = () => planIslandRoadArrival(summit, outward, 1, 8, width, height, raster, () => true, 4);
  return { plan, raster, width, summit };
}

describe('open upland arrivals', () => {
  it('turns away from a higher tier with a continuous heading and a broad bend', () => {
    const { plan, raster, width, summit } = fixture();
    const before = structuredClone(raster), path = plan()!;
    expect(path).toBeDefined();
    expect(path[0]).toEqual(summit);
    const first = path[1];
    expect((summit.y - first.y) / Math.hypot(first.x - summit.x, first.y - summit.y)).toBeGreaterThan(Math.cos(Math.PI / 90));
    expectBroadBends(path, 8);
    expect(path).toEqual(plan());
    const arrival = path.at(-1)!;
    expect(Math.abs(arrival.x - summit.x)).toBeGreaterThan(8);
    const radius = UPLAND_ARRIVAL_CLEARANCE_WIDTHS * 4;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      if (Math.hypot(dx, dy) > radius) continue;
      expect(raster.depth[Math.floor(arrival.y + dy) * width + Math.floor(arrival.x + dx)]).toBe(8);
    }
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
      for (let step = 0; step <= steps; step++) {
        expect(raster.depth[Math.floor(a.y + (b.y - a.y) * step / steps) * width
          + Math.floor(a.x + (b.x - a.x) * step / steps)]).toBe(8);
      }
    }
    expect(raster).toEqual(before);
  });

  it('does not call a narrow shelf an open arrival merely because a road fits', () => {
    expect(fixture(true).plan()).toBeUndefined();
  });

  it.each([0, Math.PI / 4, Math.PI / 2, Math.PI, Math.PI * 1.5])('fits broad tangent turns independently of orientation %f', angle => {
    const start = { x: 11, y: -7 }, heading = { x: Math.cos(angle), y: Math.sin(angle) };
    for (const sign of [-1, 1]) {
      const end = { x: start.x + heading.x * 24 - heading.y * sign * 16,
        y: start.y + heading.y * 24 + heading.x * sign * 16 };
      const road = fitRoadArrival(start, heading, end, 4, () => true)!;
      expect(road).toBeDefined();
      expect(road.points[0]).toEqual(start);
      expect(road.points.at(-1)).toEqual(end);
      expect(road.radius).toBeGreaterThanOrEqual(8);
      expectBroadBends(road.points, 8);
      expect(fitRoadArrival(start, heading, end, 4, () => true)).toEqual(road);
    }
  });

  it('rejects a corner with insufficient turning room instead of shrinking the bend into an elbow', () => {
    expect(fitRoadArrival({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 4 }, 4, () => true)).toBeUndefined();
    expect(fitRoadArrival({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 24, y: 16 }, 4, () => false)).toBeUndefined();
  });

  it.each([...Array.from({ length: 24 }, (_, i) => 902479 + i), 902506])('keeps every bend from the gully foot to the arrival broad across seed %i', seed => {
    const island = generateIslandLandform(seed);
    const network = createIslandSurface(island.world, undefined, island.ascents, island.edges, island.beach,
      undefined, island.coast ?? island.cove, island.triangles, true, true).mainRoad!;
    const road = network.ascentRoad;
    if (!road) return;
    expect(road.status).toBe(road.arrival ? 'ready' : 'partial');
    expect(road.points.length).toBeGreaterThan(1);
    expectBroadBends(road.points, network.width * 2);
  });
});
