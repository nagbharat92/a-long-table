import { describe, expect, it } from 'vitest';
import { createIslandCliffMaterial } from './render/island-cliff-material';

const wall = { top: 20, bottom: 0 };
const normal = { x: 0, y: -1, z: 0 };
const point = (x: number, z = 10, y = 2.25) => ({ x, y, z });
const hash = (x: number, y: number, z: number, seed: number) => {
  let h = seed ^ Math.imul(x, 0x632be5ab) ^ Math.imul(y, 0x85157af5) ^ Math.imul(z, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};

describe('shared procedural cliff material', () => {
  it('is deterministic across order, cache eviction, and unsigned seed equivalents', () => {
    const material = createIslandCliffMaterial(71);
    const coordinates = Array.from({ length: 4600 }, (_, i) => point(i - 2300, 2 + i % 16));
    const expected = coordinates.map(p => material.sample(p, normal, wall));
    const again = createIslandCliffMaterial(71 + 2 ** 32);
    for (let i = coordinates.length - 1; i >= 0; i -= 13) {
      expect(material.sample(coordinates[i], normal, wall)).toEqual(expected[i]);
      expect(again.sample(coordinates[i], normal, wall)).toEqual(expected[i]);
    }
    const other = createIslandCliffMaterial(72);
    expect(coordinates.slice(0, 100).filter((p, i) => other.sample(p, normal, wall).rockId !== expected[i].rockId).length).toBeGreaterThan(95);
  });

  it('does not tile every 256 units on any axis, including negative positions', () => {
    const material = createIslandCliffMaterial(17);
    for (const axis of ['x', 'y', 'z'] as const) {
      let different = 0;
      for (let i = 0; i < 80; i++) {
        const p = point(i - 40, 4 + i % 12);
        const shifted = { ...p, [axis]: p[axis] + 256 };
        if (material.sample(p, normal, wall).rockId !== material.sample(shifted, normal, wall).rockId) different++;
      }
      expect(different).toBeGreaterThan(75);
    }
  });

  it('shares structure across faces, subdivisions, and near-integer interpolation error', () => {
    const material = createIslandCliffMaterial(71);
    const p = { x: -12, y: 7, z: 11 };
    const reference = material.sample(p, normal, wall);
    for (const n of [normal, { x: 1, y: 0, z: 0 }, { x: -1, y: 2, z: 0.4 }]) {
      for (const error of [-1e-12, 0, 1e-12]) {
        const sampled = material.sample({ x: p.x + error, y: p.y - error, z: p.z + error }, n, wall);
        const { normal: _actual, ...field } = sampled;
        const { normal: _expected, ...expected } = reference;
        expect(field).toEqual(expected);
      }
    }
    const interior = material.sample(point(3.1, 8.1), normal, wall);
    expect(material.sample(point(3.9, 8.9), normal, wall)).toEqual(interior);
    expect(material.sample(point(-0.2, 8.1), normal, wall)).toEqual(material.sample(point(-0.9, 8.9), normal, wall));
  });

  it('keeps normalized shading normals in the geometric hemisphere without contaminating caches', () => {
    const material = createIslandCliffMaterial(71);
    for (let i = 0; i < 150; i++) {
      const p = point(i - 75, 1 + i % 18);
      for (const n of [normal, { x: 3, y: -4, z: 2 }, { x: 0, y: 0, z: -1 }, { x: 1e300, y: 1e300, z: 0 }]) {
        const result = material.sample(p, n, wall);
        expect(Math.hypot(result.normal.x, result.normal.y, result.normal.z)).toBeCloseTo(1, 12);
        const scale = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));
        const length = Math.hypot(n.x / scale, n.y / scale, n.z / scale);
        const dot = (result.normal.x * (n.x / scale) + result.normal.y * (n.y / scale) + result.normal.z * (n.z / scale)) / length;
        expect(dot).toBeGreaterThanOrEqual(1 / Math.sqrt(1 + 0.65 ** 2) - 1e-12);
      }
      const a = material.sample(p, normal, wall);
      a.normal.x = 999;
      Reflect.set(a.color, '0', 0);
      expect(material.sample(p, normal, wall).normal.x).not.toBe(999);
      expect(material.sample(p, normal, wall).color[0]).toBeGreaterThan(0);
    }
  });

  it('has bounded pale interiors, quiet area, sparse connected joints and tall unequal masses', () => {
    const material = createIslandCliffMaterial(71);
    let quiet = 0, deep = 0, connected = 0, pale = 0, fractures = 0, horizontal = 0, vertical = 0;
    const widths: number[] = [];
    for (let z = 2; z < 19; z++) {
      let run = 1;
      for (let x = -120; x < 120; x++) {
        const sample = material.sample(point(x, z), normal, wall);
        for (const mask of [sample.crevice, sample.fracture, sample.dirt]) {
          expect(Number.isFinite(mask) && mask >= 0 && mask <= 1).toBe(true);
        }
        expect(Number.isInteger(sample.rockId) && sample.rockId >= 0 && sample.rockId <= 0xffffffff).toBe(true);
        expect(Number.isFinite(sample.relief) && Math.abs(sample.relief) < 4).toBe(true);
        for (const c of sample.color) expect(Number.isInteger(c) && c >= 0 && c <= 255).toBe(true);
        if (sample.dirt === 0) sample.color.forEach((c, channel) =>
          expect(c).toBeGreaterThanOrEqual([232, 224, 204][channel] - 30));
        if (sample.crevice < 0.05 && sample.fracture < 0.05 && sample.dirt < 0.05) quiet++;
        if (sample.fracture > 0.1) fractures++;
        if (sample.crevice > 0.35) {
          deep++;
          if ([-1, 1].some(dz => material.sample(point(x, z + dz), normal, wall).crevice > 0.2)) connected++;
        }
        if (sample.color[0] > 215 && sample.color[1] > 205 && sample.color[2] > 185) pale++;
        const right = material.sample(point(x + 1, z), normal, wall);
        if (right.rockId !== sample.rockId) { horizontal++; widths.push(run); run = 1; } else run++;
        if (material.sample(point(x, z + 1), normal, wall).rockId !== sample.rockId) vertical++;
      }
    }
    const area = 240 * 17;
    expect(quiet / area).toBeGreaterThan(0.60);
    expect(pale / area).toBeGreaterThan(0.80);
    expect(deep / area).toBeGreaterThan(0.005);
    expect(deep / area).toBeLessThan(0.15);
    expect(connected / deep).toBeGreaterThan(0.8);
    expect(fractures / area).toBeGreaterThan(0.001);
    expect(fractures / area).toBeLessThan(0.07);
    expect(horizontal).toBeGreaterThan(vertical * 3);
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(4);
  });

  it('anchors connected soil to the actual cap and keeps base/fracture dirt restrained', () => {
    const material = createIslandCliffMaterial(71);
    for (let x = -50; x < 50; x++) {
      expect(material.sample(point(x, 19.9), normal, wall).dirt).toBe(1);
      expect(material.sample(point(x, 12), normal, { top: 12.1, bottom: 0 }).dirt).toBe(1);
      const lower = material.sample(point(x, 12), normal, wall);
      expect(lower.dirt).toBeLessThanOrEqual(0.22);
      expect(material.sample(point(x, 0.1), normal, wall).dirt).toBeLessThanOrEqual(0.22);
      expect(material.sample(point(x, 12), normal, { top: 12.1, bottom: 0 }).rockId).toBe(lower.rockId);
      expect(material.sample(point(x, 12), normal, wall)).toEqual(lower);
    }
  });

  it('recesses opposing joint and fracture shoulders beyond the underlying face lean', () => {
    const seed = 902486, material = createIslandCliffMaterial(seed);
    const phase = hash(0, 0, 0, seed) / 2 ** 32 * Math.PI * 2;
    const context = { top: 50, bottom: -30 };
    const shoulder = (x: number, z: number) => {
      const sample = material.sample(point(x, z), normal, context);
      // Remove the analytically known face lean/wave from the reconstructed
      // tangent slope. Merely changing per-rock face tilt cannot pass this.
      const wave = (x + 0.5) / 19 + 2.5 / 27 + (z + 0.5) / 43 + phase;
      const baselineX = (hash(sample.rockId, 5, 0, seed) / 2 ** 32 - 0.5) * 0.44 + 0.22 / 19 * Math.cos(wave);
      const baselineZ = (hash(sample.rockId, 7, 0, seed) / 2 ** 32 - 0.5) * 0.09 + 0.22 / 43 * Math.cos(wave);
      return { ...sample, dx: sample.normal.x / sample.normal.y - baselineX, dz: sample.normal.z / sample.normal.y - baselineZ };
    };
    let joints = 0, fractures = 0, quiet = 0, quietTilt = 0;
    for (let x = -140; x < 140; x++) for (let z = -15; z < 35; z++) {
      const a = shoulder(x, z);
      if (a.crevice > 0.05 && a.fracture === 0) {
        const b = shoulder(x + 1, z);
        if (b.rockId !== a.rockId && b.crevice > 0.05 && b.fracture === 0 && a.dx < -0.08 && b.dx > 0.08) joints++;
      }
      if (a.fracture > 0.02 && a.crevice === 0) {
        const b = shoulder(x, z + 1);
        if (b.rockId === a.rockId && b.fracture > 0.02 && b.crevice === 0 && a.dz < -0.03 && b.dz > 0.03) fractures++;
      }
      if (a.crevice === 0 && a.fracture === 0) {
        quiet++;
        if (-a.normal.y > 0.95) quietTilt++;
      }
    }
    expect(joints).toBeGreaterThan(20);
    expect(fractures).toBeGreaterThan(10);
    expect(quietTilt / quiet).toBeGreaterThan(0.95);
  });

  it('terminates cross fractures locally rather than drawing continuous horizontal strata', () => {
    const material = createIslandCliffMaterial(71);
    let found = 0;
    for (let x = -100; x < 100; x++) for (let z = -25; z < 40; z++) {
      const p = point(x, z);
      const sample = material.sample(p, normal, { top: 50, bottom: -30 });
      if (sample.fracture <= 0.2) continue;
      found++;
      const sameRock: number[] = [];
      for (let dz = -2; dz <= 2; dz++) {
        const next = material.sample(point(x, z + dz), normal, { top: 50, bottom: -30 });
        if (next.rockId === sample.rockId) sameRock.push(next.fracture);
      }
      expect(Math.min(...sameRock)).toBe(0);
    }
    expect(found).toBeGreaterThan(10);
  });

  it('keeps the bounded bisector-search guarantee below its explicit clipping limit', () => {
    // Maximum central-site distance and minimum distance to an omitted site
    // are in the warped domain. This is NOT a world-distance guarantee.
    const centralDistance = Math.sqrt(3) * (0.5 + 0.24);
    const omittedDistance = 3 - 0.5 - 0.24;
    expect(omittedDistance).toBeGreaterThan(centralDistance);
    expect((omittedDistance - centralDistance) / 2).toBeGreaterThan(0.16);
    expect((omittedDistance - centralDistance) / 2).toBeGreaterThan(0.48);
    // A radius-one shortcut would NOT support this clipping limit.
    expect(((2 - 0.5 - 0.24) - centralDistance) / 2).toBeLessThan(0.16);
  });

  it('agrees with an oversized 343-site reference search, including clipped joint clearance', () => {
    // Deliberately slow independent search, not the production neighborhood cache.
    const unit = (n: number) => n / 4294967296;
    for (const seed of [17, 71, 90210]) {
      const material = createIslandCliffMaterial(seed);
      const phase = unit(hash(0, 0, 0, seed)) * Math.PI * 2;
      for (let index = 0; index < 120; index++) {
        const x = index * 3 - 180 + 0.5, y = index % 19 - 9 + 0.5, z = index % 43 - 21 + 0.5;
        const q = [
          x / 6.5 + z * 0.012 + 0.055 * Math.sin(y / 23 + z / 47 + phase),
          y / 6.5 - z * 0.008 + 0.055 * Math.sin(x / 29 - z / 53 + phase * 1.7),
          z / 30 + 0.025 * Math.sin(x / 31 + y / 37 + phase),
        ];
        const sites: { position: number[]; id: number; d2: number }[] = [];
        for (let dz = -3; dz <= 3; dz++) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const cx = Math.floor(q[0]) + dx, cy = Math.floor(q[1]) + dy, cz = Math.floor(q[2]) + dz;
          const position = [cx, cy, cz].map((c, i) =>
            c + 0.5 + (unit(hash(cx, cy, cz, seed ^ [0x1234, 0x5678, 0x9abc][i])) * 2 - 1) * 0.24);
          sites.push({ position, id: hash(cx, cy, cz, seed), d2: position.reduce((sum, c, i) => sum + (c - q[i]) ** 2, 0) });
        }
        sites.sort((a, b) => a.d2 - b.d2);
        const nearest = sites[0];
        const clearance = Math.min(0.16, ...sites.slice(1).map(site =>
          (site.d2 - nearest.d2) / (2 * Math.hypot(...site.position.map((c, i) => c - nearest.position[i])))));
        const t = Math.max(0, Math.min(1, (clearance - 0.012) / (0.064 - 0.012)));
        const joint = 1 - t * t * (3 - 2 * t);
        const sample = material.sample({ x, y, z }, normal, { top: 50, bottom: -50 });
        expect(sample.rockId).toBe(nearest.id);
        // Activation can only attenuate the geometric joint to [.12, 1].
        expect(sample.crevice).toBeGreaterThanOrEqual(joint * 0.12 - 1e-10);
        expect(sample.crevice).toBeLessThanOrEqual(joint + 1e-10);
      }
    }
  });

  it('rejects invalid inputs explicitly, including coordinate precision limits and zero normals', () => {
    for (const seed of [NaN, Infinity, -Infinity]) expect(() => createIslandCliffMaterial(seed)).toThrow(RangeError);
    const material = createIslandCliffMaterial(71);
    for (const value of [NaN, Infinity, -Infinity, 1e10]) {
      for (const axis of ['x', 'y', 'z']) expect(() => material.sample({ ...point(0), [axis]: value }, normal, wall)).toThrow(RangeError);
      for (const edge of ['top', 'bottom']) expect(() => material.sample(point(0), normal, { ...wall, [edge]: value })).toThrow(RangeError);
    }
    for (const axis of ['x', 'y', 'z']) expect(() => material.sample(point(0), { ...normal, [axis]: NaN }, wall)).toThrow(RangeError);
    expect(() => material.sample(point(0), { x: 0, y: 0, z: 0 }, wall)).toThrow(RangeError);
    expect(() => material.sample(point(0), normal, { top: 0, bottom: 1 })).toThrow(RangeError);
    expect(() => material.sample(point(0, 0), normal, { top: 0, bottom: 0 })).not.toThrow();
  });
});
