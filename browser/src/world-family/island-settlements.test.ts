import { describe, expect, it } from 'vitest';
import type { Point, World } from './core/contracts';
import { ascentHeightAt, type IslandAscent } from './core/island-ascents';
import { generateIslandLandform } from './core/island-landform';
import type { LandTriangle } from './core/landform-study';
import { createIslandMainRoad, type IslandMainRoad } from './render/island-main-road';
import { createIslandSettlements, DEFAULT_SETTLEMENT_SETTINGS, type IslandSettlements, type SettlementSettings } from './render/island-settlements';
import { createIslandShoreField } from './render/island-shore-field';
import { createIslandSurface } from './render/island-surface';
import { rasterLandform, type LandPalette } from './render/landform-study';

function rectangle(x: number, y: number, width: number, height: number, extra: Partial<LandTriangle> = {}): LandTriangle[] {
  const a = { x, y, z: 0 }, b = { x: x + width, y, z: 0 };
  const c = { x: x + width, y: y + height, z: 0 }, d = { x, y: y + height, z: 0 };
  return [{ vertices: [a, b, c], plane: 'top', level: 0, ...extra },
    { vertices: [a, c, d], plane: 'top', level: 0, ...extra }];
}

function fixture(width = 240, height = 160, center: Point = { x: 48, y: 80 }) {
  const world: World = {
    seed: 1, generatorVersion: 'settlement-test', width, height, tileSize: 1, seaLevel: 0,
    heights: new Float32Array(width * height), cells: new Uint8Array(width * height), provenance: 'test-fixture',
  };
  const triangles = rectangle(0, 0, width, height);
  const grass = (_x: number, _y: number) => true;
  const road: IslandMainRoad = {
    status: 'ready', message: 'Synthetic existing lowland network', routes: [], uplandRoutes: [],
    ascentRoad: undefined, uplandIssue: undefined, beaches: 0, skippedBeaches: 0, unconnected: [],
    width: 4, length: width,
    commons: { center, radius: 12, frontage: 6, entrances: [] },
    coverage: (x, y) => Number(Math.hypot(x - center.x, y - center.y) <= 12
      || x >= 8 && x <= width - 8 && Math.abs(y - center.y) <= 2),
    sandCoverage: () => 0,
  };
  const plan = (options?: Partial<SettlementSettings>, turf = grass, mesh = triangles, ascents: IslandAscent[] = []) =>
    createIslandSettlements(world, mesh, ascents, turf, road, options);
  return { world, triangles, road, plan };
}

function expectSpacing(result: IslandSettlements, mainCenter: Point) {
  const envelopes = [{ center: mainCenter, radius: result.settings.mainRadius },
    ...result.circles.filter(circle => circle.kind === 'hamlet')];
  for (let i = 0; i < envelopes.length; i++) for (const other of envelopes.slice(i + 1)) {
    expect(Math.hypot(envelopes[i].center.x - other.center.x, envelopes[i].center.y - other.center.y))
      .toBeGreaterThanOrEqual(envelopes[i].radius + other.radius + result.settings.gap);
  }
}

function expectFields(result: IslandSettlements, width: number, road: IslandMainRoad) {
  const reserved = new Set<number>();
  for (const circle of result.circles.filter(circle => circle.kind === 'hamlet')) {
    const field = circle.farmlandPixels!;
    expect(field.length).toBe(circle.farmlandArea);
    expect(circle.farmlandArea).toBeGreaterThanOrEqual(result.settings.minFarmlandArea);
    const patch = new Set(field), connected = new Set([field[0]]), queue = [field[0]];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor], x = current % width;
      for (const next of [current - width, current + width, ...(x ? [current - 1] : []),
        ...(x < width - 1 ? [current + 1] : [])]) {
        if (patch.has(next) && !connected.has(next)) { connected.add(next); queue.push(next); }
      }
    }
    expect(connected.size).toBe(field.length);
    for (const i of field) {
      const x = i % width, y = Math.floor(i / width);
      expect(reserved.has(i)).toBe(false);
      reserved.add(i);
      expect(road.coverage(x + 0.5, y + 0.5, 0)).toBe(0);
      const reach = circle.radius + Math.max(circle.radius * 3, result.settings.gap);
      expect(Math.hypot(Math.abs(x + 0.5 - circle.center.x) + 0.5,
        Math.abs(y + 0.5 - circle.center.y) + 0.5)).toBeLessThanOrEqual(reach);
      for (const envelope of result.circles) {
        expect(Math.hypot(Math.max(x - envelope.center.x, envelope.center.x - x - 1, 0),
          Math.max(y - envelope.center.y, envelope.center.y - y - 1, 0)))
          .toBeGreaterThan(envelope.radius + result.settings.margin);
      }
    }
  }
  const budget = result.budget!;
  expect(budget.committedArea).toBe(budget.mainReservedArea + budget.footprintArea + budget.farmlandArea);
  expect(budget.farmlandArea).toBe(reserved.size);
  expect(budget.remainingArea + budget.committedArea).toBe(budget.usableArea);
  expect(budget.countrysideArea).toBe(Math.ceil(budget.usableArea * result.settings.countrysidePercent / 100));
  expect(budget.committedArea).toBeLessThanOrEqual(Math.max(budget.allocationLimit, budget.mainReservedArea));
  expect(budget.remainingArea).toBeGreaterThanOrEqual(Math.min(budget.countrysideArea, budget.usableArea - budget.mainReservedArea));
}

describe('deterministic lowland settlement envelopes', () => {
  it('derives counts from land capacity rather than the former two-site limit', () => {
    const normal = fixture().plan();
    const quiet = fixture().plan({ countrysidePercent: 80 });
    const larger = fixture(320, 220).plan();
    const count = (result: IslandSettlements) => result.circles.filter(circle => circle.kind === 'hamlet').length;
    expect(count(normal)).toBeGreaterThan(2);
    expect(count(quiet)).toBeLessThan(count(normal));
    expect(count(larger)).toBeGreaterThan(count(normal));
    expect(normal.settings.maxHamlets).toBe(32);
    expect(normal.budget!.stopReason).not.toBe('safety ceiling');
    expect(normal.budget!.opportunityCount).toBeLessThan(normal.budget!.candidateCount);
    expect(normal.opportunities.filter(site => site.status === 'selected')).toHaveLength(count(normal));
    expect(normal.budget!.trials).toBeGreaterThan(1);
    expectFields(normal, 240, fixture().road);
  });

  it('preserves an explicit countryside reserve even when every clearing could fit a circle', () => {
    const { plan } = fixture();
    const result = plan({ countrysidePercent: 100 });
    expect(result.circles.filter(circle => circle.kind === 'hamlet')).toEqual([]);
    expect(result.budget!.committedArea).toBe(result.budget!.mainReservedArea);
    expect(result.budget!.countrysideShortfall).toBeGreaterThan(0);
    expect(result.status).toBe('partial');
    expect(result.budget!.stopReason).toBe('land budget');
  });

  it('keeps several sites in one broad region, with fixed commons, spacing and exclusive connected fields', () => {
    const { plan, world, road, triangles } = fixture();
    const before = structuredClone({ world, triangles, commons: road.commons });
    const options = { maxHamlets: 2 }, result = plan(options);
    expect(result.budget!.stopReason).toBe('safety ceiling');
    expect(result.circles.map(circle => circle.id)).toEqual(['main', 'hamlet-1', 'hamlet-2']);
    expect(result.message).toContain('Selected 3 settlement circles.');
    expect(result.message).toContain('Main envelope fits at the fixed commons.');
    expect(result.circles[0].center).toEqual(road.commons!.center);
    expect(result.settings).toEqual({
      mainRadius: 24, hamletRadius: 16, margin: 2, gap: 16, maxHamlets: 2, countrysidePercent: 50,
      minFarmlandArea: Math.ceil(Math.PI * 16 * 16 * 2),
    });
    expect(Object.isFrozen(result.settings)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SETTLEMENT_SETTINGS)).toBe(true);
    expect(result.settings).toEqual({ ...DEFAULT_SETTLEMENT_SETTINGS, maxHamlets: 2 });
    expect(result.mainClearance).toBe(48);
    expect(result).toEqual(plan(options));
    expect({ world, triangles, commons: road.commons }).toEqual(before);
    expect(options).toEqual({ maxHamlets: 2 });
    expectSpacing(result, road.commons!.center);
    expectFields(result, world.width, road);
  });

  it('reports an interior forbidden pixel even when the main perimeter is clear, without moving commons', () => {
    const { plan, road } = fixture();
    const center = { ...road.commons!.center };
    const result = plan(undefined, (x, y) => !(Math.floor(x) === 45 && Math.floor(y) === 77));
    expect(result.status).toBe('partial');
    expect(result.message).toContain('Main envelope does not fit');
    expect(result.rejected).toContainEqual({ reason: 'main envelope does not fit', count: 1 });
    expect(result.mainClearance).toBeCloseTo(Math.sqrt(8), 7);
    expect(result.circles.every(circle => circle.kind !== 'main')).toBe(true);
    expect(road.commons!.center).toEqual(center);
    expectSpacing(result, center);
  });

  it('tests all disk-intersecting squares, not just pixel centers or circumference samples', () => {
    const { plan, road } = fixture();
    road.commons!.center = { x: 48.1, y: 80.1 };
    // This square intersects the buffered disk but its center is outside.
    const result = plan({ maxHamlets: 0 }, (x, y) => !(Math.floor(x) === 74 && Math.floor(y) === 80));
    expect(result.circles).toEqual([]);
    expect(result.message).toContain('does not fit');
  });

  it('does not fit narrow strips or shrink envelopes to force a count', () => {
    const { plan } = fixture(24, 160, { x: 12, y: 80 });
    const result = plan();
    expect(result.circles).toEqual([]);
    expect(result.status).toBe('partial');
    expect(result.settings.hamletRadius).toBe(16);
    expect(result.rejected.some(item => item.reason === 'buffered terrain fit')).toBe(true);
  });

  it.each(['diagonal', 'thin neck', 'isolated'] as const)('rejects point/insufficient-width access: %s', connection => {
    const { plan, road } = fixture(200, 140, { x: 30, y: 70 });
    road.coverage = (x, y) => Number(Math.hypot(x - 30, y - 70) < 12);
    const mesh = connection === 'diagonal'
      ? [...rectangle(4, 4, 52, 72), ...rectangle(56, 76, 140, 60)]
      : [...rectangle(4, 4, 52, 132), ...rectangle(80, 4, 116, 132),
        ...(connection === 'thin neck' ? rectangle(54, 68, 28, 4) : [])];
    const result = plan({ minFarmlandArea: 32 }, undefined, mesh);
    expect(result.circles.filter(circle => circle.kind === 'hamlet')).toEqual([]);
    expect(result.rejected.some(item => item.reason === 'inaccessible terrain pixel')).toBe(true);
  });

  it.each(['water', 'beach', 'upper tier', 'sloping top', 'cliff'] as const)('excludes an internal %s pixel or footprint', kind => {
    const { plan, triangles } = fixture();
    const patch = rectangle(44, 76, 2, 2, kind === 'water' ? { submerged: true }
      : kind === 'beach' ? { layer: 'beaches' } : kind === 'upper tier' ? { level: 1 } : {});
    if (kind === 'upper tier') for (const triangle of patch) {
      const [a, b, c] = triangle.vertices;
      triangle.vertices = [{ ...a, z: 8 }, { ...b, z: 8 }, { ...c, z: 8 }];
    }
    if (kind === 'sloping top') for (const triangle of patch) {
      const [a, b, c] = triangle.vertices;
      triangle.vertices = [{ ...a, z: 0 }, { ...b, z: 1 }, { ...c, z: 2 }];
    }
    if (kind === 'cliff') patch.splice(0, patch.length, {
      vertices: [{ x: 44, y: 76, z: 0 }, { x: 44, y: 78, z: 0 }, { x: 44, y: 78, z: 8 }],
      level: 1, plane: 'dark',
    });
    const result = plan({ maxHamlets: 0 }, undefined, [...triangles, ...patch]);
    expect(result.circles).toEqual([]);
  });

  it('excludes even zero-height gully landings and banks from occupancy', () => {
    const { plan } = fixture();
    const ascent: IslandAscent = {
      id: 0, kind: 'gully', origin: { x: 40, y: 80 }, direction: { x: 1, y: 0 },
      upperLevel: 1, lowerLevel: 0, upperHeight: 8, lowerHeight: 0, length: 10, topWidth: 4, bottomWidth: 4,
      bounds: { x: 40, y: 78, width: 10, height: 4 },
      sections: [{ from: 0, to: 10, fromHeight: 0, toHeight: 0, fromWidth: 4, toWidth: 4, role: 'pocket' }],
    };
    expect(plan({ maxHamlets: 0 }, undefined, undefined, [ascent]).circles).toEqual([]);
    ascent.sections[0].axis = { origin: { x: 140, y: 80 }, direction: { x: 1, y: 0 } };
    ascent.banks = [{ from: 0, to: 10, fromHeight: 0, toHeight: 0, fromWidth: 4, toWidth: 4, role: 'slope' }];
    expect(plan({ maxHamlets: 0 }, undefined, undefined, [ascent]).circles).toEqual([]);
  });

  it('requires a connected nearby field, not the sum of disconnected scraps', () => {
    const { plan, road } = fixture();
    // Roads divide the fields but not the terrain-safe access graph.
    road.coverage = (x, y) => Number(Math.floor(x) % 12 < 2 || Math.floor(y) % 12 < 2
      || Math.hypot(x - 48, y - 80) <= 12);
    const result = plan({ minFarmlandArea: 500 });
    expect(result.circles.filter(circle => circle.kind === 'hamlet')).toEqual([]);
    expect(result.rejected.some(item => item.reason === 'opportunity: farmland')).toBe(true);
  });

  it('reports zero/fewer-than-requested hamlets normally and never reuses farmland', () => {
    const { plan } = fixture(120, 110, { x: 30, y: 55 });
    const result = plan({ maxHamlets: 8 });
    expect(result.status).toBe('ready');
    expect(result.circles.filter(circle => circle.kind === 'hamlet').length).toBeLessThan(8);
    const noField = fixture().plan({ minFarmlandArea: 1e9 });
    expect(noField.status).toBe('ready');
    expect(noField.circles.map(circle => circle.kind)).toEqual(['main']);
    expect(noField.budget!.stopReason).toBe('land budget');
    expect(fixture().plan({ maxHamlets: 0 }).status).toBe('ready');
  });

  it('reports missing commons explicitly and does not invent an anchor', () => {
    const { plan, road } = fixture();
    road.commons = undefined;
    expect(plan()).toMatchObject({ status: 'unsupported', circles: [],
      rejected: [{ reason: 'missing commons', count: 1 }] });
  });

  it('does not treat land without an existing lowland road as connected', () => {
    const { plan, road } = fixture();
    road.coverage = () => 0;
    const result = plan();
    expect(result.status).toBe('partial');
    expect(result.circles.map(circle => circle.kind)).toEqual(['main']);
    expect(result.message).toContain('No road-width-safe');
  });

  it.each([
    { mainRadius: NaN }, { hamletRadius: Infinity }, { margin: 0 }, { gap: -1 }, { minFarmlandArea: 0 },
    { maxHamlets: -1 }, { maxHamlets: 1.5 }, { maxHamlets: 33 }, { maxHamlets: NaN },
    { countrysidePercent: -1 }, { countrysidePercent: 101 }, { countrysidePercent: NaN },
  ])('throws explicit RangeError for invalid settings %j', options => {
    expect(() => fixture().plan(options)).toThrow(RangeError);
  });

  it('rejects invalid grids, terrain, anchors and road coverage', () => {
    const { plan, world, road, triangles } = fixture();
    world.tileSize = NaN;
    expect(() => plan()).toThrow(RangeError);
    world.tileSize = 1;
    world.width = 2049; world.height = 2049;
    expect(() => plan()).toThrow(RangeError);
    world.width = 240; world.height = 160;
    triangles[0].vertices[0].x = Infinity;
    expect(() => plan()).toThrow(RangeError);
    triangles[0].vertices[0].x = 0;
    road.commons!.center.x = NaN;
    expect(() => plan()).toThrow(RangeError);
    road.commons!.center.x = 48;
    road.width = 0;
    expect(() => plan()).toThrow(RangeError);
    road.width = 4;
    road.coverage = () => NaN;
    expect(() => plan()).toThrow(RangeError);
  });

  it.each([902479, 902484, 902486, 902498, 5, 19])('keeps actual seed %i terrain-safe without forcing counts', seed => {
    const island = generateIslandLandform(seed), shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast ?? island.cove, island.triangles);
    const grass = (x: number, y: number) => surface.material(x, y) === 'turf';
    const beach = (x: number, y: number) => ['dry-sand', 'wet-sand'].includes(surface.material(x, y));
    const road = createIslandMainRoad(island.world, island.triangles, island.ascents, shore, grass, beach,
      (x, y) => surface.material(x, y) === 'dry-sand');
    const result = createIslandSettlements(island.world, island.triangles, island.ascents, grass, road);
    if (seed === 902484) {
      const hamlets = result.circles.filter(circle => circle.kind === 'hamlet');
      expect(hamlets.length).toBeGreaterThan(2);
      expect(hamlets.some(circle => circle.center.x < road.commons!.center.x - circle.radius
        && circle.center.y < road.commons!.center.y - circle.radius)).toBe(true);
      expect(hamlets.some(circle => circle.roadside)).toBe(true);
      expect(hamlets.some(circle => !circle.roadside)).toBe(true);
      for (const circle of hamlets) {
        let intersectsRoad = false;
        for (let y = Math.floor(circle.center.y - circle.radius); y <= circle.center.y + circle.radius; y++) {
          for (let x = Math.floor(circle.center.x - circle.radius); x <= circle.center.x + circle.radius; x++) {
            if (Math.hypot(x + 0.5 - circle.center.x, y + 0.5 - circle.center.y) <= circle.radius
              && road.coverage(x + 0.5, y + 0.5, 0) > 0) intersectsRoad = true;
          }
        }
        expect(circle.roadside).toBe(intersectsRoad);
      }
    }
    if (seed === 5) {
      // An explicit study setting, never an automatic fallback for the default radius.
      const tuned = createIslandSettlements(island.world, island.triangles, island.ascents, grass, road, { mainRadius: 18 });
      expect(tuned.status, tuned.message).toBe('ready');
      expect(tuned.circles[0].kind).toBe('main');
      expect(tuned.circles.filter(circle => circle.kind === 'hamlet').length).toBeGreaterThan(0);
      expect(tuned.circles[0].center).toEqual(road.commons!.center);
      expect(tuned.settings.mainRadius).toBe(18);
      expect(result.settings.mainRadius).toBe(24);
    }
    expect(result.status).not.toBe('unsupported');
    expect(result.circles.length).toBeLessThanOrEqual(result.settings.maxHamlets + 1);
    expectSpacing(result, road.commons!.center);
    expectFields(result, island.world.width * island.world.tileSize, road);
    const width = island.world.width * island.world.tileSize, height = island.world.height * island.world.tileSize;
    const color = [0, 0, 0] as const;
    const palette: LandPalette = {
      water: color, top: color, light: color, middle: color, dark: color,
      levels: Array.from({ length: 1 + Math.max(...island.triangles.map(triangle => triangle.level)) }, () => color),
    };
    const raster = rasterLandform('plan', palette, [], {
      triangles: island.triangles, viewport: { width, height, origin: { x: 0, y: 0 } },
    });
    for (const circle of result.circles) {
      if (circle.kind === 'main') expect(circle.center).toEqual(road.commons!.center);
      const radius = circle.radius + result.settings.margin;
      for (let y = Math.floor(circle.center.y - radius); y <= circle.center.y + radius; y++) {
        for (let x = Math.floor(circle.center.x - radius); x <= circle.center.x + radius; x++) {
          if (Math.hypot(Math.max(x - circle.center.x, circle.center.x - x - 1, 0),
            Math.max(y - circle.center.y, circle.center.y - y - 1, 0)) > radius) continue;
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThan(width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThan(height);
          expect(grass(x + 0.5, y + 0.5)).toBe(true);
          const i = y * width + x;
          expect(raster.depth[i]).toBeCloseTo(0, 7);
          expect(raster.levels[i]).toBe(0);
          expect(raster.beach?.[i]).toBe(0);
          expect(raster.submerged?.[i]).toBe(0);
          expect(island.ascents.some(ascent => ascentHeightAt(ascent, { x: x + 0.5, y: y + 0.5 }) !== undefined)).toBe(false);
        }
      }
    }
  });
});
