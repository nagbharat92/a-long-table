import { describe, expect, it } from 'vitest';
import {
  generateLandform, validateLandform, distanceToLandBoundary, landPolygonArea, LANDFORM_ATTEMPT_LIMIT,
} from '../src/core/landform-generation';
import { LANDFORM_FIXTURE, RABBIT_WORLD_FOOTPRINT, landHeightAt, landformTriangles } from '../src/core/landform-study';
import { rasterLandform, rasterRabbit, studyScreenPoint, STUDY_WIDTH, STUDY_HEIGHT, type LandPalette } from '../src/render/landform-study';

const palette: LandPalette = {
  water: [82, 105, 106], top: [182, 198, 147],
  light: [184, 181, 159], middle: [147, 152, 139], dark: [116, 127, 120],
  levels: [[211, 217, 184], [164, 187, 142], [112, 142, 120]],
};

describe('procedural landform compositions', () => {
  it('is deterministic, rejects invalid seeds and leaves the reference untouched', () => {
    const before = JSON.stringify(LANDFORM_FIXTURE);
    expect(generateLandform(43)).toEqual(generateLandform(43));
    expect(generateLandform(43).masses).not.toEqual(generateLandform(44).masses);
    expect(JSON.stringify(LANDFORM_FIXTURE)).toBe(before);
    for (const seed of [-1, 1000000, NaN, Infinity, 1.5]) expect(() => generateLandform(seed)).toThrow('Landform seed');
  });

  it('validates actual topology, support, winding, short edges and mass hierarchy', () => {
    const good = generateLandform(0).masses;
    expect(validateLandform(good)).toEqual([]);
    expect(validateLandform([])).not.toEqual([]);
    const edit = (level: number, boundary: typeof good[number]['boundary']) =>
      good.map((mass, i) => i === level ? { ...mass, boundary } : mass);
    expect(validateLandform(edit(0, [...good[0].boundary].reverse())).join(' ')).toContain('reversed');
    const crossing = [...good[0].boundary];
    [crossing[1], crossing[8]] = [crossing[8], crossing[1]];
    expect(validateLandform(edit(0, crossing)).join(' ')).toContain('self-intersecting');
    expect(validateLandform(edit(2, good[2].boundary.map(p => ({ x: p.x + 100, y: p.y })))).join(' ')).toContain('unsupported');
    expect(validateLandform(edit(0, [{ x: NaN, y: 0 }, ...good[0].boundary.slice(1)])).join(' ')).toContain('invalid');
    expect(validateLandform(edit(1, good[1].boundary.map(p => ({ x: p.x * 0.1, y: p.y * 0.1 })))).join(' ')).toContain('hierarchy');
    expect(validateLandform(good.map((mass, i) => i === 2 ? { ...mass, floor: 0 } : mass)).join(' ')).toContain('elevations');
    expect(validateLandform(good.map((mass, i) => i === 2 ? { ...mass, height: mass.floor + 2 } : mass)).join(' ')).toContain('elevations');
  });

  it('keeps composition paired across contour modes', () => {
    for (const seed of [0, 1, 7, 42, 43, 1024, 999999]) {
      const simple = generateLandform(seed, false), refined = generateLandform(seed, true);
      expect(simple.attempts).toBe(refined.attempts);
      expect(simple.rejected).toEqual(refined.rejected);
      expect(simple.masses.map(m => m.boundary.length)).toEqual(refined.masses.map(m => m.boundary.length));
      for (let level = 0; level < 3; level++) {
        simple.masses[level].boundary.forEach((point, index) => {
          const other = refined.masses[level].boundary[index];
          expect(Math.hypot(point.x - other.x, point.y - other.y)).toBeLessThan(3.2);
        });
      }
    }
  });

  it('changes silhouettes and elevation composition, not only coordinates or texture', () => {
    const samples = Array.from({ length: 16 }, (_, seed) => generateLandform(seed, false));
    const plans = samples.map(sample => rasterLandform('plan', palette, sample.masses).levels);
    const outlineChanges: number[] = [], compositionChanges: number[] = [];
    for (let i = 1; i < plans.length; i++) {
      let union = 0, outline = 0, composition = 0;
      for (let pixel = 0; pixel < plans[i].length; pixel++) {
        const a = plans[i - 1][pixel], b = plans[i][pixel];
        if (a >= 0 || b >= 0) union++;
        if ((a >= 0) !== (b >= 0)) outline++;
        if (a !== b) composition++;
      }
      outlineChanges.push(outline / union);
      compositionChanges.push(composition / union);
    }
    expect(outlineChanges.reduce((sum, value) => sum + value, 0) / outlineChanges.length).toBeGreaterThan(0.20);
    expect(compositionChanges.reduce((sum, value) => sum + value, 0) / compositionChanges.length).toBeGreaterThan(0.35);
    expect(Math.min(...compositionChanges)).toBeGreaterThan(0.18);
    expect(new Set(samples.map(sample => sample.masses[0].boundary.length)).size).toBeGreaterThanOrEqual(4);
    const positions = samples.map(({ masses }) => {
      const center = masses[2].boundary.reduce((sum, p) => ({ x: sum.x + p.x / masses[2].boundary.length, y: sum.y + p.y / masses[2].boundary.length }), { x: 0, y: 0 });
      return `${center.x > -4}:${center.y > -2}`;
    });
    expect(new Set(positions).size).toBe(4);
    console.info('Consecutive-seed outline changes:', outlineChanges, 'elevation-layout changes:', compositionChanges);
  });

  it('varies open space, shelf exposure, mass offset and height without shrinking character scale', () => {
    const samples = Array.from({ length: 64 }, (_, seed) => generateLandform(seed, false));
    const open = samples.map(sample => sample.metrics.openGround);
    const shelves = samples.map(sample => sample.metrics.exposedShelf);
    const offsets = samples.map(sample => sample.metrics.shoulderOffset);
    const middle = samples.map(sample => sample.masses[1].height);
    const peaks = samples.map(sample => sample.masses[2].height);
    const rises = samples.map(sample => sample.masses[2].height - sample.masses[2].floor);
    expect(Math.max(...open) - Math.min(...open)).toBeGreaterThan(0.30);
    expect(Math.min(...open)).toBeLessThan(0.42);
    expect(Math.max(...open)).toBeGreaterThan(0.70);
    expect(Math.max(...shelves) - Math.min(...shelves)).toBeGreaterThan(0.30);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(0.45);
    expect(Math.max(...middle) - Math.min(...middle)).toBeGreaterThanOrEqual(14);
    expect(Math.max(...peaks) - Math.min(...peaks)).toBeGreaterThanOrEqual(24);
    expect(Math.max(...rises) - Math.min(...rises)).toBeGreaterThanOrEqual(18);
    for (const { masses, metrics } of samples) {
      const areas = masses.map(mass => landPolygonArea(mass.boundary));
      expect(metrics.openGround).toBeCloseTo((areas[0] - areas[1]) / areas[0], 10);
      expect(metrics.exposedShelf).toBeCloseTo((areas[1] - areas[2]) / areas[1], 10);
      expect(metrics.heights).toEqual(masses.map(mass => mass.height));
      expect(areas[0] - areas[1]).toBeGreaterThanOrEqual(1800);
      expect(areas[1] - areas[2]).toBeGreaterThanOrEqual(500);
      expect(areas[1]).toBeGreaterThanOrEqual(1800);
      expect(areas[2]).toBeGreaterThanOrEqual(450);
    }
    console.info('Contrast ranges:', {
      open: [Math.min(...open), Math.max(...open)], exposedShelf: [Math.min(...shelves), Math.max(...shelves)],
      offset: [Math.min(...offsets), Math.max(...offsets)],
      shelfHeights: [Math.min(...middle), Math.max(...middle)],
      summitHeights: [Math.min(...peaks), Math.max(...peaks)], upperRises: [Math.min(...rises), Math.max(...rises)],
    });
  });

  it('joins shared outer cliff faces with matching split vertices instead of forced terrace rings', () => {
    let shared = 0;
    for (let seed = 0; seed < 16; seed++) {
      for (const contours of [false, true]) {
        const { masses } = generateLandform(seed, contours);
        for (let level = 1; level < 3; level++) {
          const lower = masses[level - 1].boundary;
          for (const point of masses[level].boundary) {
            if (distanceToLandBoundary(point, lower) > 1e-7) continue;
            expect(lower.some(other => Math.hypot(point.x - other.x, point.y - other.y) < 1e-7)).toBe(true);
            shared++;
          }
        }
      }
    }
    expect(shared).toBeGreaterThan(32);
  });

  it('produces supported, framed, nondegenerate shapes across consecutive seeds and boundaries', () => {
    const seeds = [...Array.from({ length: 128 }, (_, i) => i),
      ...Array.from({ length: 128 }, (_, i) => (i + 1) * 7751), 255, 1024, 65535, 902479, 999998, 999999];
    let maxAttempts = 0;
    const ratios: number[] = [];
    for (const seed of seeds) {
      const result = generateLandform(seed);
      maxAttempts = Math.max(maxAttempts, result.attempts);
      expect(result.attempts).toBeLessThanOrEqual(LANDFORM_ATTEMPT_LIMIT);
      expect(result.rejected).toHaveLength(result.attempts - 1);
      expect(validateLandform(result.masses)).toEqual([]);
      expect(result.placements.map(p => landHeightAt(p, result.masses))).toEqual(result.masses.map(mass => mass.height));
      expect(landHeightAt(result.probe, result.masses)).toBe(0);
      for (const [level, placement] of result.placements.entries()) {
        for (const mass of result.masses.slice(level)) {
          expect(distanceToLandBoundary(placement, mass.boundary)).toBeGreaterThanOrEqual(RABBIT_WORLD_FOOTPRINT);
        }
      }
      const triangles = landformTriangles(result.masses);
      for (const [level, mass] of result.masses.entries()) {
        const tops = triangles.filter(t => t.level === level && t.plane === 'top');
        expect(tops.every(t => t.vertices.every(p => p.z === mass.height))).toBe(true);
        const walls = triangles.filter(t => t.level === level && t.plane !== 'top');
        expect(walls.every(t => t.vertices.every(p => p.z === mass.floor || p.z === mass.height))).toBe(true);
        expect(mass.floor).toBe(level === 0 ? -4 : result.masses[level - 1].height);
        const area = tops
          .reduce((sum, t) => sum + landPolygonArea(t.vertices), 0);
        expect(area).toBeCloseTo(landPolygonArea(mass.boundary), 7);
        for (const p of mass.boundary) {
          for (const projection of ['current', 'oblique', 'plan'] as const) {
            for (const z of [mass.floor, mass.height]) {
              const screen = studyScreenPoint({ ...p, z }, projection);
              expect(screen.x).toBeGreaterThan(1);
              expect(screen.x).toBeLessThan(STUDY_WIDTH - 1);
              expect(screen.y).toBeGreaterThan(1);
              expect(screen.y).toBeLessThan(STUDY_HEIGHT - 1);
            }
          }
        }
      }
      ratios.push(landPolygonArea(result.masses[2].boundary) / landPolygonArea(result.masses[1].boundary));
    }
    expect(Math.max(...ratios) - Math.min(...ratios)).toBeGreaterThan(0.12);
    console.info(`Landform study: ${seeds.length} seeds valid; maximum ${maxAttempts} / ${LANDFORM_ATTEMPT_LIMIT} attempts.`);
  }, 60000);

  it('rasterizes generated elevation regions without gaps and preserves all three levels', () => {
    for (const seed of [0, 7, 43, 999999]) {
      const { masses } = generateLandform(seed);
      const raster = rasterLandform('plan', palette, masses);
      for (let y = 0; y < STUDY_HEIGHT; y++) {
        for (let x = 0; x < STUDY_WIDTH; x++) {
          const world = { x: x + 0.5 - 112, y: y + 0.5 - 128 };
          const height = landHeightAt(world, masses);
          const expected = masses.findIndex(m => m.height === height);
          if (raster.levels[y * STUDY_WIDTH + x] !== expected) throw new Error(`Seed ${seed}: plan seam at ${x},${y}.`);
        }
      }
      for (const projection of ['current', 'oblique'] as const) {
        expect(new Set(rasterLandform(projection, palette, masses).levels)).toEqual(new Set([-1, 0, 1, 2]));
      }
    }
  });

  it('measures scale-marker occlusion in both projections, including hidden low ground', () => {
    const rabbit = { width: 18, height: 29, pixels: new Uint8ClampedArray(18 * 29 * 4).fill(255) };
    let hidden = 0;
    for (const seed of Array.from({ length: 16 }, (_, i) => i)) {
      const { masses, placements, probe } = generateLandform(seed);
      for (const projection of ['current', 'oblique'] as const) {
        for (const [level, placement] of placements.entries()) {
          const result = rasterRabbit(rasterLandform(projection, palette, masses), rabbit, placement, projection);
          expect(result.visible + result.hidden).toBe(84);
          if (level === 2) expect(result.visible).toBeGreaterThan(60);
          hidden += result.hidden;
        }
        const result = rasterRabbit(rasterLandform(projection, palette, masses), rabbit, probe, projection);
        expect(result.visible + result.hidden).toBeGreaterThan(0);
      }
    }
    expect(hidden).toBeGreaterThan(0);
  });
});
