import { describe, expect, it } from 'vitest';
import {
  ascentSectionCoordinates, ascentSectionHeightAt, type IslandAscent,
} from './core/island-ascents';
import { generateIslandLandform } from './core/island-landform';
import { containsLandPoint } from './core/landform-study';
import { createIslandAscentRoad } from './render/island-ascent-road';
import { createIslandEnvironment } from './render/island-environment';
import { DEFAULT_SUN } from './render/island-sun';
import { UPLAND_ARRIVAL_CLEARANCE_WIDTHS } from './render/island-road-arrival';

function fixture(plateauDepth = 24) {
  const width = 128, height = 96;
  const ascent: IslandAscent = {
    id: 3, kind: 'gully', origin: { x: 80, y: 24 }, direction: { x: 0, y: 1 },
    upperLevel: 1, lowerLevel: 0, upperHeight: 8, lowerHeight: 0,
    length: 76, topWidth: 12, bottomWidth: 12,
    bounds: { x: 38, y: 24, width: 48, height: 40 },
    sections: [
      { from: 0, to: 4, fromHeight: 8, toHeight: 8, fromWidth: 12, toWidth: 12,
        role: 'pocket', axis: { origin: { x: 80, y: 24 }, direction: { x: 0, y: 1 } } },
      { from: 4, to: 28, fromHeight: 8, toHeight: 4, fromWidth: 12, toWidth: 12,
        role: 'slope', axis: { origin: { x: 80, y: 28 }, direction: { x: 0, y: 1 } } },
      { from: 28, to: 40, fromHeight: 4, toHeight: 4, fromWidth: 12, toWidth: 12,
        role: 'pocket', axis: { origin: { x: 80, y: 52 }, direction: { x: 0, y: 1 } } },
      { from: 40, to: 64, fromHeight: 4, toHeight: 0, fromWidth: 12, toWidth: 12,
        role: 'slope', axis: { origin: { x: 74, y: 58 }, direction: { x: -1, y: 0 } } },
      { from: 64, to: 76, fromHeight: 0, toHeight: 0, fromWidth: 12, toWidth: 12,
        role: 'pocket', axis: { origin: { x: 50, y: 58 }, direction: { x: -1, y: 0 } } },
    ],
  };
  const raster = { depth: new Float64Array(width * height).fill(-Infinity), levels: new Int8Array(width * height).fill(-1) };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const point = { x: x + 0.5, y: y + 0.5 }, index = y * width + x;
    if (point.x <= 38 && point.y >= 40 && point.y <= 80) {
      raster.depth[index] = 0;
      raster.levels[index] = 0;
    }
    if (point.x >= 68 && point.x <= 92 && point.y >= 24 - plateauDepth && point.y <= 24) {
      raster.depth[index] = 8;
      raster.levels[index] = 1;
    }
    for (const section of ascent.sections) {
      const local = ascentSectionCoordinates(ascent, section, point);
      if (local.x < section.from || local.x > section.to || Math.abs(local.y) > section.fromWidth / 2) continue;
      raster.depth[index] = ascentSectionHeightAt(ascent, section, point);
      raster.levels[index] = 1;
    }
  }
  const grass = (x: number, y: number) => Number.isFinite(raster.depth[Math.floor(y) * width + Math.floor(x)]);
  const approach = { x: 35.5, y: 58 };
  const create = () => createIslandAscentRoad(ascent, approach, width, height, raster, grass, 4);
  return { ascent, raster, approach, create, width };
}

describe('gully road continuation', () => {
  it('climbs the actual floor, rounds its turn and ends in supported open summit ground', () => {
    const { ascent, raster, approach, create } = fixture();
    const before = structuredClone({ ascent, raster });
    const road = create();
    expect(road.status, road.message).toBe('ready');
    expect(road.ascentId).toBe(3);
    expect(road.points[0]).toEqual({ ...approach, z: 0 });
    expect(road.summitEntrance).toEqual({ x: 80, y: 24, z: 8 });
    expect(road.arrival!.z).toBe(8);
    expect(road.arrival!.y).toBeLessThan(14);
    expect(road.points.at(-1)).toEqual(road.arrival);
    expect(create().points).toEqual(road.points);
    expect(road.points).not.toContainEqual({ x: 80, y: 58, z: 4 });
    for (let i = 0; i < road.points.length; i++) {
      const point = road.points[i];
      expect(road.coverage(point.x, point.y, point.z)).toBeGreaterThan(0.9);
      expect(road.coverage(point.x, point.y, point.z + 0.01)).toBe(0);
      expect(road.coverage(point.x, point.y, point.z + 2)).toBe(0);
      if (i) {
        expect(point.z).toBeGreaterThanOrEqual(road.points[i - 1].z - 1e-7);
        expect(Math.hypot(point.x - road.points[i - 1].x, point.y - road.points[i - 1].y)).toBeLessThanOrEqual(0.5 + 1e-7);
      }
    }
    expect(road.coverage(80, 40, 6)).toBeGreaterThan(0.9);
    expect(road.coverage(78.5, 40, 6)).toBeGreaterThan(0);
    expect(road.coverage(77.5, 40, 6)).toBe(0);
    expect(road.coverage(84, 40, 6)).toBe(0);
    expect(road.coverage(-1, -1, 0)).toBe(0);
    expect(() => road.coverage(80, 40, NaN)).toThrow('finite');
    expect({ ascent, raster }).toEqual(before);
  });

  it('reports a constrained summit without forcing an arrival or changing terrain', () => {
    const { create } = fixture(4);
    const road = create();
    expect(road.status).toBe('partial');
    expect(road.arrival).toBeUndefined();
    expect(road.points.at(-1)).toEqual(road.summitEntrance);
    expect(road.message).toContain('no open upland arrival fits');
  });

  it('rejects a broken floor instead of clipping the road or crossing unsupported terrain', () => {
    const { create, raster, width } = fixture();
    for (let y = 52; y < 64; y++) raster.depth[y * width + 62] = -Infinity;
    const before = raster.depth.slice();
    const road = create();
    expect(road.status).toBe('unsupported');
    expect(road.points).toEqual([]);
    expect(road.arrival).toBeUndefined();
    expect(road.coverage(80, 40, 6)).toBe(0);
    expect(road.message).toContain('full-width clearance');
    expect(raster.depth).toEqual(before);
  });

  it('rejects an unsupported shoulder even when the centerline is intact', () => {
    const { create, raster, width } = fixture();
    for (let y = 34; y < 46; y++) raster.depth[y * width + 82] = -Infinity;
    expect(create().status).toBe('unsupported');
  });

  it.each([902479, 902498, 902482, 902486, 902488, 902492, 902497, 7])('renders the climb on its own height while preserving diagnostics and geometry on seed %i', seed => {
    const island = generateIslandLandform(seed), before = structuredClone(island);
    const sun = { ...DEFAULT_SUN, mapSize: 512 as const, shadowStrength: 0 };
    const enabled = createIslandEnvironment(island, sun, undefined, { mainRoad: true });
    const baseline = createIslandEnvironment(island, sun);
    const network = enabled.surface.mainRoad!, road = network.ascentRoad!;
    expect(network.status, network.message).toBe('ready');
    expect(road.status).toBe('ready');
    expect(road.points[0]).toEqual({ ...network.uplandRoutes[0].points[0], z: 0 });
    const ascent = island.ascents.find(item => item.id === road.ascentId)!;
    const approach = network.uplandRoutes[0].points;
    const a = approach[1], b = approach[0], c = road.points[1];
    expect(((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y))
      / (Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y))).toBeGreaterThanOrEqual(0.9);
    expect(road.points.at(-1)!.z).toBe(ascent.upperHeight);
    const rising = road.points.filter(point => point.z > 1 && point.z < ascent.upperHeight - 1);
    expect(rising.length).toBeGreaterThan(10);
    const point = rising[Math.floor(rising.length / 2)];
    const triangle = island.triangles.find(triangle => triangle.plane === 'top'
      && triangle.ascentId === ascent.id && containsLandPoint(triangle.vertices, point))!;
    expect(triangle).toBeDefined();
    expect(network.coverage(point.x, point.y, point.z)).toBeGreaterThan(0.9);
    expect(network.coverage(point.x, point.y)).toBe(0);
    expect(enabled.surface.shade(triangle, point)).not.toEqual(baseline.surface.shade(triangle, point));
    expect(enabled.surface.regions(triangle, point)).toEqual(baseline.surface.regions(triangle, point));
    expect(enabled.surface.shadeLayer(triangle, point, undefined, { groundMask: true }))
      .toEqual(baseline.surface.shadeLayer(triangle, point, undefined, { groundMask: true }));
    for (const wall of island.triangles.filter(triangle => triangle.plane !== 'top' && triangle.ascentId === ascent.id)) {
      const center = wall.vertices.reduce((sum, p) => ({ x: sum.x + p.x / 3, y: sum.y + p.y / 3, z: sum.z + p.z / 3 }),
        { x: 0, y: 0, z: 0 });
      expect(enabled.surface.shade(wall, center)).toEqual(baseline.surface.shade(wall, center));
    }
    const arrival = road.arrival!;
    const radius = network.width * UPLAND_ARRIVAL_CLEARANCE_WIDTHS;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      if (Math.hypot(dx, dy) > radius) continue;
      const sample = { x: arrival.x + dx, y: arrival.y + dy };
      expect(island.triangles.some(triangle => triangle.plane === 'top'
        && triangle.level === ascent.upperLevel && triangle.vertices.every(vertex => vertex.z === arrival.z)
        && containsLandPoint(triangle.vertices, sample)), `arrival lacks room on seed ${seed}: ${JSON.stringify(sample)}`).toBe(true);
    }
    const top = island.triangles.find(triangle => triangle.plane === 'top'
      && triangle.ascentId === undefined && containsLandPoint(triangle.vertices, arrival)
      && triangle.vertices.every(vertex => vertex.z === arrival.z))!;
    expect(top).toBeDefined();
    expect(enabled.surface.shade(top, arrival)).not.toEqual(baseline.surface.shade(top, arrival));
    const viewport = { width: 24, height: 24, origin: { x: 12 - point.x, y: 12 - point.y } };
    expect(enabled.render('plan', viewport).raster.pixels).not.toEqual(baseline.render('plan', viewport).raster.pixels);
    expect(island).toEqual(before);
  });
});
