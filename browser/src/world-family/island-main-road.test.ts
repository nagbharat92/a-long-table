import { describe, expect, it } from 'vitest';
import type { Point } from './core/contracts';
import { generateIslandLandform } from './core/island-landform';
import { COMMONS_FRONTAGE, COMMONS_RADIUS, createIslandMainRoad, MAIN_ROAD_MIN_BEACH_AREA, MAIN_ROAD_WIDTH } from './render/island-main-road';
import { createIslandShoreField } from './render/island-shore-field';
import { createIslandSurface } from './render/island-surface';
import { rasterLandform, type LandPalette } from './render/landform-study';
import { ascentHeightAt, ascentSectionPolygon, ascentSectionPosition, type IslandAscent } from './core/island-ascents';
import { containsLandPoint } from './core/landform-study';
import { crossesItself } from './render/island-road-layout';
import { createGroundBeachClearance } from './render/island-ground-mask';

function onFlatLanding(ascents: readonly IslandAscent[], point: Point): boolean {
  return ascents.some(ascent => {
    const section = ascent.sections.at(-1);
    return ascent.lowerLevel === 0 && section?.role === 'pocket'
      && section.fromHeight === 0 && section.toHeight === 0
      && containsLandPoint(ascentSectionPolygon(ascent, section), point);
  });
}

describe('village commons road prototype', () => {
  it('keeps the commons connected to the gully on seed 902506', () => {
    const island = generateIslandLandform(902506), before = structuredClone(island);
    const shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast ?? island.cove, island.triangles);
    const road = createIslandMainRoad(island.world, island.triangles, island.ascents, shore,
      (x, y) => surface.material(x, y) === 'turf',
      (x, y) => ['dry-sand', 'wet-sand'].includes(surface.material(x, y)),
      (x, y) => surface.material(x, y) === 'dry-sand');
    expect(road.routes).toHaveLength(road.beaches);
    expect(road.unconnected).toEqual([]);
    expect(road.uplandRoutes).toHaveLength(1);
    expect(road.uplandIssue).toBeUndefined();
    const approach = road.uplandRoutes[0], commons = road.commons!, climb = road.ascentRoad!;
    expect(Math.hypot(commons.center.x - approach.slopeEntrance.x, commons.center.y - approach.slopeEntrance.y))
      .toBeLessThanOrEqual(COMMONS_RADIUS + MAIN_ROAD_WIDTH * 6);
    expect(climb.points[0]).toEqual({ ...approach.points[0], z: 0 });
    expect(climb.points.at(-1)).toEqual(climb.summitEntrance);
    expect(climb.summitEntrance.z).toBe(16);
    expect(climb.status).toBe('partial');
    expect(climb.message).toContain('no open upland arrival fits');
    expect(climb.arrival).toBeUndefined();
    for (const point of climb.points) {
      expect(road.coverage(point.x, point.y, point.z)).toBeGreaterThan(0.9);
    }
    expect(island).toEqual(before);
  });
  it.each([902497, 902498, 902500, 902502, 902486, 902479, 902482, 902488, 153028, 77, 5, 19, 2])('connects every eligible beach with deterministic safe routes for seed %i', seed => {
    const island = generateIslandLandform(seed), before = structuredClone(island);
    const shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast ?? island.cove, island.triangles);
    const grass = (x: number, y: number) => surface.material(x, y) === 'turf';
    const beach = (x: number, y: number) => ['dry-sand', 'wet-sand'].includes(surface.material(x, y));
    const drySand = (x: number, y: number) => surface.material(x, y) === 'dry-sand';
    const road = createIslandMainRoad(island.world, island.triangles, island.ascents, shore, grass, beach, drySand);
    const repeated = createIslandMainRoad(island.world, island.triangles, island.ascents, shore, grass, beach, drySand);
    expect(road.routes).toEqual(repeated.routes);
    expect(road.commons).toEqual(repeated.commons);
    expect(road.uplandRoutes).toEqual(repeated.uplandRoutes);
    expect(road.status).toBe(repeated.status);
    expect(road.width).toBe(MAIN_ROAD_WIDTH);
    expect(road.message.length).toBeGreaterThan(20);
    expect(road.routes.length + road.unconnected.length).toBe(road.beaches);
    expect(new Set([...road.routes, ...road.unconnected].map(item => item.beachId)).size).toBe(road.beaches);
    expect(road.width).toBe(4);
    expect(road.beaches).toBeGreaterThan(0);
    expect(road.status, road.message).toBe('ready');
    expect(road.routes).toHaveLength(road.beaches);
    expect(road.commons).toBeDefined();
    if (seed === 5 || seed === 19) {
      expect(island.world.elevationHeights).toEqual([0]);
      expect(island.ascents).toEqual([]);
      expect(road.uplandRoutes).toEqual([]);
      expect(road.message).toContain('without a gully approach');
    }
    if (seed === 902486) {
      expect(road.beaches).toBe(2);
      expect(road.skippedBeaches).toBe(3);
      expect(road.routes).toHaveLength(2);
      expect(road.commons).toBeDefined();
      expect(road.message).toContain('3 small shores left without roads');
    }
    if (seed === 902479) {
      expect(road.beaches).toBe(2);
      expect(road.routes).toHaveLength(2);
      expect(road.status, road.message).toBe('ready');
      expect(new Set(road.routes.map(route => JSON.stringify(route.commonsEntrance))).size).toBe(1);
      const first = road.routes[0];
      for (const route of road.routes.slice(1)) {
        expect(route.points.slice(0, -2).some(point => first.points.slice(0, -2)
          .some(existing => point.x === existing.x && point.y === existing.y))).toBe(true);
      }
    }
    if (road.routes.length) {
      for (const route of road.routes) {
        expect(route.points.length).toBeGreaterThan(1);
        const start = route.points[0];
        expect(beach(route.beachEntrance.x, route.beachEntrance.y)).toBe(true);
        expect(Math.hypot(start.x - route.beachEntrance.x, start.y - route.beachEntrance.y)).toBeLessThanOrEqual(13);
        expect(route.mouth.points[0]).toEqual(start);
        expect(route.mouth.boundary).toEqual(route.beachEntrance);
        const next = route.points[1], head = Math.hypot(next.x - start.x, next.y - start.y);
        expect(((start.x - next.x) * route.mouth.outward.x
          + (start.y - next.y) * route.mouth.outward.y) / head).toBeGreaterThanOrEqual(Math.SQRT1_2);
        const mouthHeading = route.mouth.points[1];
        const mouthLength = Math.hypot(mouthHeading.x - start.x, mouthHeading.y - start.y);
        expect(-((next.x - start.x) * (mouthHeading.x - start.x)
          + (next.y - start.y) * (mouthHeading.y - start.y)) / (head * mouthLength)).toBeGreaterThan(0.98);
        for (let i = 1; i < route.points.length - 1; i++) {
          const a = route.points[i - 1], b = route.points[i], c = route.points[i + 1];
          const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y);
          if (ab < 1e-6 || bc < 1e-6) continue;
          expect(((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (ab * bc),
            `road elbow on seed ${seed} at ${JSON.stringify(b)}`).toBeGreaterThan(0.5);
        }
        expect(route.mouth.sandLength).toBeGreaterThan(0);
        expect(route.mouth.sandLength).toBeLessThanOrEqual(MAIN_ROAD_WIDTH * 2);
        const seam = route.mouth.points.findIndex(point => point.x === route.beachEntrance.x
          && point.y === route.beachEntrance.y);
        expect(seam).toBeGreaterThan(0);
        for (const point of route.mouth.points.slice(0, seam + 1)) {
          if (drySand(point.x, point.y)) {
            expect(road.coverage(point.x, point.y)).toBe(0);
            continue;
          }
          expect(road.coverage(point.x, point.y), `disconnected mouth ${route.beachId} at ${JSON.stringify(point)}`).toBeGreaterThan(0.5);
        }
        expect(road.coverage(route.mouth.points.at(-1)!.x, route.mouth.points.at(-1)!.y)).toBeLessThan(0.15);
      }
      expect(road.uplandRoutes.length).toBeLessThanOrEqual(1);
      const commons = road.commons!;
      expect(commons).toBeDefined();
      expect(commons.radius).toBe(COMMONS_RADIUS);
      expect(commons.frontage).toBe(COMMONS_FRONTAGE);
      expect(road.coverage(commons.center.x, commons.center.y)).toBe(1);
      for (let y = -COMMONS_RADIUS; y <= COMMONS_RADIUS; y++) {
        for (let x = -COMMONS_RADIUS; x <= COMMONS_RADIUS; x++) {
          if (Math.hypot(x + 0.5, y + 0.5) <= COMMONS_RADIUS) {
            expect(road.coverage(commons.center.x + x + 0.5, commons.center.y + y + 0.5)).toBe(1);
          }
        }
      }
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 32) {
        const radius = COMMONS_RADIUS * 1.095 + COMMONS_FRONTAGE;
        const point = { x: commons.center.x + Math.cos(angle) * radius, y: commons.center.y + Math.sin(angle) * radius };
        expect(grass(point.x, point.y)).toBe(true);
        expect(island.ascents.some(ascent => ascentHeightAt(ascent, point) !== undefined)).toBe(false);
      }
      const network = [...road.routes, ...road.uplandRoutes];
      let outerChecks = 0;
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 32) {
        const point = {
          x: Math.floor(commons.center.x + Math.cos(angle) * (COMMONS_RADIUS + 0.75)) + 0.5,
          y: Math.floor(commons.center.y + Math.sin(angle) * (COMMONS_RADIUS + 0.75)) + 0.5,
        };
        if (Math.hypot(point.x - commons.center.x, point.y - commons.center.y) <= COMMONS_RADIUS
          || road.routes.some(route => Math.hypot(point.x - route.beachEntrance.x, point.y - route.beachEntrance.y) < 16)) continue;
        const nearRoad = network.some(route => route.points.slice(1).some((b, i) => {
          const a = route.points[i], dx = b.x - a.x, dy = b.y - a.y;
          const squared = dx * dx + dy * dy;
          const t = squared ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared)) : 0;
          return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t) < 4;
        }));
        if (nearRoad) continue;
        expect(road.coverage(point.x, point.y), 'commons has a lobe outside its circle').toBe(0);
        outerChecks++;
      }
      expect(outerChecks).toBeGreaterThan(0);
      const side = (a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }) =>
        (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      for (let r = 0; r < network.length; r++) {
        expect(crossesItself(network[r].points), `self-crossing route ${r}`).toBe(false);
        for (const other of network.slice(r + 1)) {
          const points = network[r].points;
          for (let i = 1; i < points.length; i++) for (let j = 1; j < other.points.length; j++) {
            const a = points[i - 1], b = points[i], c = other.points[j - 1], d = other.points[j];
            expect(side(a, b, c) * side(a, b, d) < -1e-7
              && side(c, d, a) * side(c, d, b) < -1e-7, `unjoined road crossing ${JSON.stringify({ r, a, b, c, d })}`).toBe(false);
          }
          const common = points.findIndex(p => other.points.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 1e-7));
          if (common >= 0) {
            const next = other.points.findIndex(q => Math.hypot(points[common].x - q.x, points[common].y - q.y) < 1e-7);
            expect(points.slice(common), 'roads split after joining').toEqual(other.points.slice(next));
          }
        }
      }
      expect(new Set(network.map(route => JSON.stringify(route.commonsEntrance))).size).toBe(commons.entrances.length);
      for (let i = 0; i < commons.entrances.length; i++) {
        const a = commons.entrances[i];
        for (const b of commons.entrances.slice(i + 1)) {
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(7.5);
        }
      }
      for (const route of road.uplandRoutes) {
        const end = route.points[0];
        const ascent = island.ascents.find(item => item.id === route.ascentId)!;
        expect(ascent.lowerLevel).toBe(0);
        const last = ascent.sections.at(-1)!;
        expect(route.slopeEntrance).toEqual(ascentSectionPosition(ascent, last, last.from));
        expect(Math.hypot(end.x - route.slopeEntrance.x, end.y - route.slopeEntrance.y)).toBeLessThanOrEqual(8);
        const climb = road.ascentRoad!;
        expect(climb.ascentId).toBe(route.ascentId);
        expect(climb.status).toBe('ready');
        expect(climb.points[0]).toEqual({ ...end, z: 0 });
        const before = route.points[1], after = climb.points[1];
        expect(((end.x - before.x) * (after.x - end.x) + (end.y - before.y) * (after.y - end.y))
          / (Math.hypot(end.x - before.x, end.y - before.y) * Math.hypot(after.x - end.x, after.y - end.y)))
          .toBeGreaterThanOrEqual(0.9);
      }
      for (const route of network) {
        expect(route.points.at(-1)).toEqual(route.commonsEntrance);
        expect(commons.entrances).toContainEqual(route.commonsEntrance);
        const radial = Math.hypot(route.commonsEntrance.x - commons.center.x, route.commonsEntrance.y - commons.center.y);
        expect(radial).toBeGreaterThan(COMMONS_RADIUS * 0.75);
        expect(radial).toBeLessThan(COMMONS_RADIUS);
        expect(road.coverage(route.commonsEntrance.x, route.commonsEntrance.y)).toBeGreaterThan(0.9);
        if (route.points.length >= 3) {
          const a = route.points.at(-3)!, b = route.points.at(-2)!, c = route.points.at(-1)!;
          const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
          const magnitude = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);
          expect(dot / magnitude).toBeGreaterThan(0.25);
        }
        for (let i = 1; i < route.points.length; i++) {
          const a = route.points[i - 1], b = route.points[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
          for (let step = 0; step <= steps; step++) {
            const x = a.x + (b.x - a.x) * step / steps, y = a.y + (b.y - a.y) * step / steps;
            expect(road.coverage(x, y)).toBeGreaterThan(0.9);
            expect(Math.hypot(x - commons.center.x, y - commons.center.y),
              'roads terminate at commons mouths, not across the center').toBeGreaterThanOrEqual(COMMONS_RADIUS * 0.75);
          }
        }
      }
      const { world } = island, width = world.width * world.tileSize, height = world.height * world.tileSize;
      const color = [0, 0, 0] as const;
      const palette: LandPalette = {
        water: color, top: color, light: color, middle: color, dark: color,
        levels: Array.from({ length: 5 }, () => color),
      };
      const raster = rasterLandform('plan', palette, [], {
        triangles: island.triangles, viewport: { width, height, origin: { x: 0, y: 0 } },
      });
      let covered = 0, sandCarried = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const coverage = road.coverage(x + 0.5, y + 0.5);
        if (surface.material(x + 0.5, y + 0.5) === 'wet-sand') expect(coverage).toBe(0);
        if (!coverage) continue;
        const i = y * width + x;
        covered++;
        expect(raster.depth[i]).toBeCloseTo(0, 7);
        const point = { x: x + 0.5, y: y + 0.5 };
        expect(raster.levels[i] === 0 || onFlatLanding(island.ascents, point)).toBe(true);
        expect(raster.beach?.[i]).toBe(0);
        expect(grass(x + 0.5, y + 0.5)).toBe(true);
        if (road.sandCoverage(x + 0.5, y + 0.5) > 0) sandCarried++;
        const onAscent = island.ascents.some(ascent => ascentHeightAt(ascent, point) !== undefined);
        expect(!onAscent || onFlatLanding(island.ascents, point)).toBe(true);
      }
      expect(covered).toBeGreaterThan(0);
      expect(sandCarried).toBeGreaterThan(road.routes.length * 8);
      expect(covered).toBeLessThan(road.length * 7 + Math.PI * COMMONS_RADIUS ** 2 * 1.3
        + road.routes.length * MAIN_ROAD_WIDTH ** 2 * 4);
      let interior = 0;
      for (let y = -COMMONS_RADIUS + 3; y <= COMMONS_RADIUS - 3; y++) {
        for (let x = -COMMONS_RADIUS + 3; x <= COMMONS_RADIUS - 3; x++) {
          if (Math.hypot(x, y) > COMMONS_RADIUS - 3) continue;
          interior++;
          expect(road.coverage(commons.center.x + x, commons.center.y + y)).toBe(1);
        }
      }
      expect(interior).toBeGreaterThan(200);
    } else {
      expect(road.status).toBe('unsupported');
      expect(road.length).toBe(0);
      expect(road.commons).toBeUndefined();
      expect(road.uplandRoutes).toEqual([]);
    }
    expect(road.coverage(-1, -1)).toBe(0);
    expect(() => road.coverage(NaN, 0)).toThrow('finite');
    expect(road.sandCoverage(-1, -1)).toBe(0);
    expect(() => road.sandCoverage(NaN, 0)).toThrow('finite');
    expect(island).toEqual(before);
  });

  it('joins the marked beach entrance through the flat gully landing instead of folding back toward the sand', () => {
    const island = generateIslandLandform(902492), before = structuredClone(island);
    const surface = createIslandSurface(island.world, undefined, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles, true, true);
    const road = surface.mainRoad!;
    expect(road.status, road.message).toBe('ready');
    const beach = road.routes.find(route => route.beachEntrance.y > 250)!;
    expect(beach.beachEntrance).toEqual({ x: 179.5, y: 264.5 });
    const width = island.world.width * island.world.tileSize, height = island.world.height * island.world.tileSize;
    const sand = Uint8Array.from({ length: width * height }, (_, i) =>
      Number(surface.material(i % width + 0.5, Math.floor(i / width) + 0.5) === 'dry-sand'));
    const clearance = createGroundBeachClearance(width, height, sand);
    let peak = 0, escaped = false;
    for (let i = 1; i < beach.points.length && !escaped; i++) {
      const a = beach.points[i - 1], b = beach.points[i], steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
      for (let step = 0; step <= steps; step++) {
        const point = { x: a.x + (b.x - a.x) * step / steps, y: a.y + (b.y - a.y) * step / steps, z: 0 };
        const inland = clearance(point);
        expect(inland, 'beach approach folded back before clearing the funnel').toBeGreaterThanOrEqual(peak - road.width / 2);
        peak = Math.max(peak, inland);
        if (inland >= road.width * 4) { escaped = true; break; }
      }
    }
    expect(escaped).toBe(true);
    const foot = road.uplandRoutes[0].points[0];
    expect(onFlatLanding(island.ascents, foot)).toBe(true);
    expect(road.coverage(foot.x, foot.y)).toBeGreaterThan(0.9);
    expect(road.ascentRoad!.points[0]).toEqual({ ...foot, z: 0 });
    expect(island).toEqual(before);
  });

  it.each([0, 1, 2, 3, 7, 11, 41, 71])('preserves beach connectivity on additional seed %i', seed => {
    const island = generateIslandLandform(seed), shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles, true, true);
    const road = surface.mainRoad!;
    if (seed === 1) {
      expect(road.status).toBe('partial');
      expect(road.beaches).toBe(4);
      expect(road.routes).toHaveLength(3);
      expect(road.unconnected.map(issue => issue.beachId)).toEqual([2]);
    } else {
      expect(road.status, road.message).toBe('ready');
      expect(road.routes).toHaveLength(road.beaches);
      expect(road.unconnected).toEqual([]);
    }
  });

  it('renders broad sand-covered shoulders without painting road material onto the beach', () => {
    const island = generateIslandLandform(902479), shore = createIslandShoreField(island.world);
    const baseline = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles);
    const enabled = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles, true, true);
    const road = enabled.mainRoad!;
    const top = island.triangles.find(triangle => triangle.plane === 'top' && triangle.level === 0
      && !triangle.submerged && triangle.vertices.every(point => point.z === 0))!;
    for (const route of road.routes) {
      const { boundary, outward } = route.mouth;
      const sand = { ...boundary, z: 0 };
      expect(baseline.material(sand.x, sand.y)).toBe('dry-sand');
      expect(enabled.shade(top, sand)).toEqual(baseline.shade(top, sand));
      let shoulders = 0;
      for (const side of [-1, 1]) {
        const x = boundary.x - outward.x * 2 - outward.y * side * 3.5;
        const y = boundary.y - outward.y * 2 + outward.x * side * 3.5;
        if (baseline.material(x, y) !== 'turf') continue;
        shoulders++;
        expect(road.coverage(x, y)).toBeGreaterThan(0.5);
        expect(road.sandCoverage(x, y)).toBeGreaterThan(0.9);
        expect(enabled.regions(top, { x, y, z: 0 })).toEqual(baseline.regions(top, { x, y, z: 0 }));
      }
      expect(shoulders).toBeGreaterThan(0);
    }
  });

  it('only considers coastal sand components at or above the minimum area', () => {
    const island = generateIslandLandform(902479), shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles);
    const width = island.world.width * island.world.tileSize;
    const height = island.world.height * island.world.tileSize;
    const color = [0, 0, 0] as const;
    const palette: LandPalette = {
      water: color, top: color, light: color, middle: color, dark: color,
      levels: Array.from({ length: 5 }, () => color),
    };
    const raster = rasterLandform('plan', palette, [], {
      triangles: island.triangles, viewport: { width, height, origin: { x: 0, y: 0 } },
    });
    const sand = (i: number) => Number.isFinite(raster.depth[i]) && raster.depth[i] <= 1e-7
      && raster.levels[i] === 0 && !raster.submerged?.[i]
      && ['dry-sand', 'wet-sand'].includes(surface.material(i % width + 0.5, Math.floor(i / width) + 0.5));
    const start = Array.from(raster.depth.keys()).find(i => sand(i)
      && shore.sample(i % width + 0.5, Math.floor(i / width) + 0.5).beachDistance <= island.world.tileSize)!;
    const pixels = [start], selected = new Set(pixels);
    for (let cursor = 0; cursor < pixels.length && pixels.length < MAIN_ROAD_MIN_BEACH_AREA; cursor++) {
      const current = pixels[cursor], x = current % width, y = Math.floor(current / width);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height || selected.has(next) || !sand(next)) continue;
        selected.add(next);
        pixels.push(next);
        if (pixels.length === MAIN_ROAD_MIN_BEACH_AREA) break;
      }
    }
    expect(pixels).toHaveLength(MAIN_ROAD_MIN_BEACH_AREA);
    for (const area of [MAIN_ROAD_MIN_BEACH_AREA - 1, MAIN_ROAD_MIN_BEACH_AREA]) {
      const patch = new Set(pixels.slice(0, area));
      const road = createIslandMainRoad(island.world, island.triangles, [], shore, () => false,
        (x, y) => patch.has(Math.floor(y) * width + Math.floor(x)), () => false);
      expect(road.beaches).toBe(area < MAIN_ROAD_MIN_BEACH_AREA ? 0 : 1);
      expect(road.skippedBeaches).toBe(area < MAIN_ROAD_MIN_BEACH_AREA ? 1 : 0);
      expect(road.routes).toEqual([]);
    }
  });

  it('joins beaches without slope entrances and accounts for blocked exits', () => {
    const island = generateIslandLandform(902479), shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles);
    const beach = (x: number, y: number) => ['dry-sand', 'wet-sand'].includes(surface.material(x, y));
    const grass = (x: number, y: number) => surface.material(x, y) === 'turf';
    const drySand = (x: number, y: number) => surface.material(x, y) === 'dry-sand';
    const missingSlope = createIslandMainRoad(island.world, island.triangles, [], shore, grass, beach, drySand);
    expect(missingSlope.status, missingSlope.message).toBe('ready');
    expect(missingSlope.routes).toHaveLength(2);
    expect(missingSlope.commons).toBeDefined();
    expect(missingSlope.uplandRoutes).toEqual([]);
    expect(missingSlope.unconnected).toEqual([]);
    expect(missingSlope.message).toContain('without a gully approach');
    const blockedExits = createIslandMainRoad(island.world, island.triangles, island.ascents, shore, () => false, beach, drySand);
    expect(blockedExits.beaches).toBe(2);
    expect(blockedExits.routes).toEqual([]);
    expect(blockedExits.unconnected).toHaveLength(2);
    expect(blockedExits.message).toContain('No full-width grassy exit');
    const partial = createIslandMainRoad(island.world, island.triangles, island.ascents, shore,
      (x, y) => x < 260 && grass(x, y), beach, drySand);
    expect(partial.status, partial.message).toBe('partial');
    expect(partial.routes.length).toBeGreaterThan(0);
    expect(partial.routes.length + partial.unconnected.length).toBe(2);
  });

  it('does not squeeze a commons into grass with insufficient settlement frontage', () => {
    const island = generateIslandLandform(902479), shore = createIslandShoreField(island.world);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast, island.triangles);
    const road = createIslandMainRoad(island.world, island.triangles, island.ascents, shore,
      (x, y) => x % 24 < 12 && surface.material(x, y) === 'turf',
      (x, y) => ['dry-sand', 'wet-sand'].includes(surface.material(x, y)),
      (x, y) => surface.material(x, y) === 'dry-sand');
    expect(road.beaches).toBe(2);
    expect(road.status).toBe('unsupported');
    expect(road.commons).toBeUndefined();
    expect(road.routes).toEqual([]);
    expect(road.uplandRoutes).toEqual([]);
    expect(road.unconnected).toHaveLength(road.beaches);
  });

  it('leaves normal surfaces opt-in and reports missing geometry without inventing a road', () => {
    const island = generateIslandLandform(902479), shore = createIslandShoreField(island.world);
    const road = createIslandMainRoad(island.world, [], island.ascents, shore, () => true, () => false, () => false);
    expect(road.status).toBe('unsupported');
    expect(road.message).toContain('No coastal sand beaches');
    expect(road.coverage(200, 200)).toBe(0);
    const surface = createIslandSurface(island.world, shore, island.ascents, island.edges, island.beach,
      undefined, island.coast ?? island.cove, island.triangles);
    expect(surface.mainRoad).toBeUndefined();
    expect(() => createIslandMainRoad({ ...island.world, width: 0 }, [], [], shore, () => true, () => false, () => false)).toThrow('bounded');
  });
});
