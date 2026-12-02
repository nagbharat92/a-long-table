import { describe, expect, it } from 'vitest';
import { connectLandform, connectedHeightAt, connectionHeightAt, type ConnectedLandform } from '../src/core/landform-connections';
import { LANDFORM_FIXTURE, RABBIT_WORLD_FOOTPRINT, containsLandPoint, type LandPoint } from '../src/core/landform-study';
import { generateLandform } from '../src/core/landform-generation';
import { rasterLandform, STUDY_WIDTH, STUDY_HEIGHT, STUDY_ORIGIN } from '../src/render/landform-study';

const palette = {
  water: [0, 0, 0], top: [1, 1, 1], light: [2, 2, 2], middle: [3, 3, 3], dark: [4, 4, 4],
  levels: [[1, 1, 1], [2, 2, 2], [3, 3, 3]],
};

function assertConnected(terrain: ConnectedLandform): void {
  expect(terrain.connections).toHaveLength(terrain.masses.length - 1);
  for (const c of terrain.connections) {
    expect(c.width).toBeGreaterThanOrEqual(10);
    expect(c.slope).toBeLessThanOrEqual(0.85);
    expect(c.rise / c.length).toBeCloseTo(c.slope, 10);
    expect(Math.hypot(c.end.x - c.start.x, c.end.y - c.start.y)).toBeCloseTo(c.length, 10);
    const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
    for (let along = -6; along <= c.length + 6; along += 0.5) {
      for (let across = -c.width / 2; across <= c.width / 2; across += 0.5) {
        const p = { x: c.start.x + dx * along - dy * across, y: c.start.y + dy * along + dx * across };
        expect(containsLandPoint(terrain.masses[c.level - 1].boundary, p)).toBe(true);
        for (const higher of terrain.masses.slice(c.level + 1)) expect(containsLandPoint(higher.boundary, p)).toBe(false);
        if (along < -1e-6) expect(containsLandPoint(terrain.masses[c.level].boundary, p)).toBe(false);
        if (along > c.length + 1e-6) expect(containsLandPoint(terrain.masses[c.level].boundary, p)).toBe(true);
      }
    }
    expect(connectionHeightAt(c.start, c)).toBeCloseTo(c.start.z, 10);
    expect(connectionHeightAt(c.end, c)).toBeCloseTo(c.end.z, 10);
    expect(connectionHeightAt({ x: c.start.x - dx, y: c.start.y - dy }, c)).toBeUndefined();
  }
  for (let i = 0; i < terrain.connections.length; i++) {
    const a = terrain.connections[i];
    const corners = (c: typeof a): LandPoint[] => {
      const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
      return [c.start, c.end].flatMap(p => [-1, 1].map(side => ({
        x: p.x - dy * side * c.width / 2, y: p.y + dx * side * c.width / 2,
      })));
    };
    for (const b of terrain.connections.slice(i + 1)) {
      const separated = [a, b].some(c => {
        const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
        return [[dx, dy], [-dy, dx]].some(([x, y]) => {
          const aa = corners(a).map(p => p.x * x + p.y * y), bb = corners(b).map(p => p.x * x + p.y * y);
          return Math.max(...aa) < Math.min(...bb) || Math.max(...bb) < Math.min(...aa);
        });
      });
      expect(separated).toBe(true);
    }
  }
  expect(terrain.route[0].z).toBe(terrain.masses[0].height);
  expect(terrain.route.at(-1)!.z).toBe(terrain.masses.at(-1)!.height);
  for (let i = 0; i + 1 < terrain.route.length; i++) {
    const a = terrain.route[i], b = terrain.route[i + 1], distance = Math.hypot(b.x - a.x, b.y - a.y);
    expect(distance).toBeLessThanOrEqual(1 + 1e-7);
    expect(b.z).toBeGreaterThanOrEqual(a.z - 1e-7);
    expect(Math.abs(b.z - a.z)).toBeLessThanOrEqual(distance * 0.85 + 1e-7);
    for (let j = 0; j <= 4; j++) {
      const t = j / 4, p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      expect(connectedHeightAt(p, terrain)).toBeCloseTo(a.z + (b.z - a.z) * t, 7);
    }
  }
  for (const center of terrain.route) {
    expect(Math.max(...topHeights(center, terrain))).toBeCloseTo(center.z, 7);
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
      const p = { x: center.x + Math.cos(angle) * RABBIT_WORLD_FOOTPRINT,
        y: center.y + Math.sin(angle) * RABBIT_WORLD_FOOTPRINT };
      const z = connectedHeightAt(p, terrain);
      expect(z).toBeDefined();
      expect(Math.abs(z! - center.z)).toBeLessThanOrEqual(RABBIT_WORLD_FOOTPRINT * 0.85 + 1e-7);
      expect(Math.max(...topHeights(p, terrain))).toBeCloseTo(z!, 7);
    }
  }
  for (const triangle of terrain.triangles) {
    expect(triangle.vertices.every(v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z))).toBe(true);
    const [a, b, c] = triangle.vertices;
    const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    expect(Math.hypot(nx, ny, nz)).toBeGreaterThan(1e-7);
    if (triangle.plane === 'top') expect(nz).toBeGreaterThan(0);
  }
}

function topHeights(point: LandPoint, terrain: ConnectedLandform): number[] {
  return terrain.triangles.filter(t => t.plane === 'top').flatMap(({ vertices: [a, b, c] }) => {
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const u = ((point.x - a.x) * (c.y - a.y) - (point.y - a.y) * (c.x - a.x)) / area;
    const v = ((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)) / area;
    return u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7
      ? [a.z + u * (b.z - a.z) + v * (c.z - a.z)] : [];
  });
}

function assertPlanPixels(terrain: ConnectedLandform): void {
  const plan = rasterLandform('plan', palette, terrain.masses, { triangles: terrain.triangles });
  for (let y = 0; y < STUDY_HEIGHT; y++) {
    for (let x = 0; x < STUDY_WIDTH; x++) {
      const height = connectedHeightAt({ x: x + 0.5 - STUDY_ORIGIN.x, y: y + 0.5 - STUDY_ORIGIN.y }, terrain);
      const index = y * STUDY_WIDTH + x;
      if (height === undefined) expect(plan.levels[index]).toBe(-1);
      else expect(plan.depth[index]).toBeCloseTo(height, 7);
    }
  }
}

describe('connected terrain', () => {
  it('covers every plan pixel at the queried height, and has no projected water through solid terrain', () => {
    const terrain = connectLandform();
    assertPlanPixels(terrain);
    for (const projection of ['oblique', 'current'] as const) {
      const raster = rasterLandform(projection, palette, terrain.masses, { triangles: terrain.triangles });
      const holes: string[] = [];
      for (let y = 0; y < STUDY_HEIGHT; y++) {
        for (let x = 0; x < STUDY_WIDTH; x++) {
          if (raster.levels[y * STUDY_WIDTH + x] !== -1) continue;
          const sx = x + 0.5 - STUDY_ORIGIN.x, sy = y + 0.5 - STUDY_ORIGIN.y;
          for (let z = terrain.masses[0].floor + 0.25; z < terrain.masses.at(-1)!.height; z += 0.5) {
            const sum = (sy + z) / 0.425, difference = sx / 0.85;
            const p = projection === 'oblique' ? { x: (sum + difference) / 2, y: (sum - difference) / 2 }
              : { x: sx, y: sy + z };
            const height = connectedHeightAt(p, terrain);
            if (height !== undefined && z < height - 0.01) {
              holes.push(`${x},${y}`);
              break;
            }
          }
        }
      }
      expect(holes, projection).toEqual([]);
    }
  });

  it('creates deterministic broad, supported, traversable fixture ramps without mutating input', () => {
    const before = JSON.stringify(LANDFORM_FIXTURE);
    const terrain = connectLandform();
    assertConnected(terrain);
    for (const c of terrain.connections) {
      expect(c.start.x + c.start.y).toBeGreaterThan(c.end.x + c.end.y);
      expect(c.start.y).toBeGreaterThan(c.end.y);
    }
    expect(connectLandform()).toEqual(terrain);
    expect(JSON.stringify(LANDFORM_FIXTURE)).toBe(before);
  });

  it('carves the real high surface instead of burying ramps beneath plateau triangles', () => {
    const terrain = connectLandform();
    for (const c of terrain.connections) {
      for (let t = 0.03; t < 0.99; t += 0.03) {
        for (const lateral of [-0.49, 0, 0.49]) {
          const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
          const p = { x: c.start.x + dx * c.length * t - dy * c.width * lateral,
            y: c.start.y + dy * c.length * t + dx * c.width * lateral };
          expect(Math.max(...topHeights(p, terrain))).toBeCloseTo(connectionHeightAt(p, c)!, 7);
        }
      }
      const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
      for (const triangle of terrain.triangles.filter(t => t.level === c.level && t.plane !== 'top')) {
        const [a, b, d] = triangle.vertices;
        const local = (p: LandPoint) => ({ x: (p.x - c.start.x) * dx + (p.y - c.start.y) * dy,
          y: -(p.x - c.start.x) * dy + (p.y - c.start.y) * dx });
        const center = { x: (a.x + b.x + d.x) / 3, y: (a.y + b.y + d.y) / 3 };
        const q = local(center);
        if (q.x <= 1e-6 || q.x >= c.length - 1e-6) continue;
        if (Math.abs(q.y) < c.width / 2 - 1e-6) {
          expect((a.z + b.z + d.z) / 3).toBeLessThanOrEqual(connectionHeightAt(center, c)! + 1e-7);
        }
        if (Math.abs(Math.abs(q.y) - c.width / 2) > 1e-6
          || !triangle.vertices.every(v => Math.abs(local(v).y - q.y) < 1e-6)) continue;
        const nx = (b.y - a.y) * (d.z - a.z) - (b.z - a.z) * (d.y - a.y);
        const ny = (b.z - a.z) * (d.x - a.x) - (b.x - a.x) * (d.z - a.z);
        const cut = containsLandPoint(terrain.masses[c.level].boundary, center);
        const sign = Math.sign(q.y) * (cut ? -1 : 1);
        expect(nx * -dy * sign + ny * dx * sign).toBeGreaterThan(0);
      }
    }
  });

  it('reports unsupported geometry explicitly', () => {
    expect(() => connectLandform([])).toThrow(/ascending/);
    expect(() => connectLandform(LANDFORM_FIXTURE.map((m, i) => i ? m : { ...m, floor: -Infinity }))).toThrow(/finite/);
    expect(() => connectLandform(LANDFORM_FIXTURE.map((m, i) => i ? m : { ...m, boundary: [...m.boundary].reverse() }))).toThrow(/finite/);
    expect(() => connectLandform(LANDFORM_FIXTURE.map((m, i) => i !== 2 ? m : { ...m,
      boundary: m.boundary.map(p => ({ x: p.x + 200, y: p.y })) }))).toThrow(/fully supported/);
    expect(() => connectLandform(LANDFORM_FIXTURE.map((m, i) => i ? { ...m, height: m.height + 500 * i,
      floor: i === 1 ? 0 : 520 } : m))).toThrow(/No supported/);
  });

  it('reports representative generated seed support without accepting invalid routes', () => {
    let supported = 0;
    const unsupported: number[] = [];
    for (const seed of [1, 2, 3, 7, 42, 123, 2026, 999999]) {
      const sample = generateLandform(seed);
      let terrain: ConnectedLandform;
      try { terrain = connectLandform(sample.masses); }
      catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message, `seed ${seed}`).toMatch(/^No (supported|nonintersecting)/);
        unsupported.push(seed);
        continue;
      }
      assertConnected(terrain);
      assertPlanPixels(terrain);
      supported++;
    }
    console.info(`Connected generated seed coverage: ${supported}/8 supported; unsupported: ${unsupported.join(', ') || 'none'}`);
    expect(supported + unsupported.length).toBe(8);
    expect(supported).toBe(5);
    expect(unsupported).toEqual([7, 123, 2026]);
  }, 120_000);

  it('completes fixture and seeds 0–7 in both contour modes, or explains the unsupported level', () => {
    assertConnected(connectLandform());
    for (const contours of [false, true]) {
      const supported: number[] = [], unsupported: number[] = [];
      for (let seed = 0; seed < 8; seed++) {
        const sample = generateLandform(seed, contours);
        let terrain: ConnectedLandform;
        try { terrain = connectLandform(sample.masses); }
        catch (error) {
          expect(error).toBeInstanceOf(Error);
          const level = seed === 6 ? 1 : 2;
          expect((error as Error).message).toBe(
            `No supported 12-unit ramp and 6-unit landings for level ${level} (${sample.masses[level].id}).`,
          );
          unsupported.push(seed);
          continue;
        }
        assertConnected(terrain);
        assertPlanPixels(terrain);
        supported.push(seed);
      }
      console.info(`Fixture + seeds 0–7 (${contours ? 'refined' : 'simple'}): fixture supported; `
        + `${supported.length}/8 generated complete [${supported.join(', ')}]; unsupported [${unsupported.join(', ')}].`);
      expect(supported).toEqual([0, 1, 2, 3, 4, 5]);
      expect(unsupported).toEqual([6, 7]);
    }
  }, 120_000);
});
