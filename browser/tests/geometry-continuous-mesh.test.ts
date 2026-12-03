import { describe, expect, it } from 'vitest';
import { buildContinuousMesh, sampleContinuousMesh, type ContinuousMesh } from '../src/geometry-lab/continuous-mesh';
import type { Point } from '../src/geometry-lab/geometry';
import { createLandmarkRegistration, type LandmarkRegistration } from '../src/geometry-lab/landmark-registration';
import { createLandmarkMesh } from '../src/geometry-lab/landmarks';
import { artworkFit, defaultRegistration, isolatedProjectionReference } from '../src/geometry-lab/projection';
import grass from './fixtures/geometry-grass-01-landmarks.json';
import guided from './fixtures/geometry-guided-grass-landmarks.json';

const square = isolatedProjectionReference('square', .5);
const hex = isolatedProjectionReference('hex', .5);
const alignment = { x: .018, y: -.027, scale: 1.04 };
const mix = (a: Point, b: Point, t: number) => ({ x: a.x * (1 - t) + b.x * t, y: a.y * (1 - t) + b.y * t });
const area = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function expectPoint(actual: Point | undefined, expected: Point) {
  expect(actual?.x).toBeCloseTo(expected.x, 6);
  expect(actual?.y).toBeCloseTo(expected.y, 6);
}

function makeSquareRecord(fixture = guided): LandmarkRegistration {
  const mesh = createLandmarkMesh(square, fixture.image)!;
  const landmarks: Record<string, Point> = fixture.landmarks;
  const points = mesh.landmarks.map(({ id }) => landmarks[id]);
  return createLandmarkRegistration(square, fixture.image, defaultRegistration, { mesh, points });
}

function requireMesh(result: ReturnType<typeof buildContinuousMesh>): ContinuousMesh {
  if (!result.mesh) throw new Error(result.error);
  return result.mesh;
}

function forward(mesh: ContinuousMesh, vertices: readonly Point[], point: Point): Point {
  for (const [a, b, c] of mesh.triangles) {
    const [p, q, r] = [mesh.source[a], mesh.source[b], mesh.source[c]];
    const determinant = area(p, q, r);
    const u = area(r, p, point) / determinant, v = area(p, q, point) / determinant;
    if (Math.min(u, v, 1 - u - v) < -1e-10) continue;
    const [A, B, C] = [vertices[a], vertices[b], vertices[c]];
    return { x: A.x * (1 - u - v) + B.x * u + C.x * v, y: A.y * (1 - u - v) + B.y * u + C.y * v };
  }
  throw new Error('Original PNG point was not covered by the mesh');
}

const hexImage = { width: hex.frame.width, height: hex.frame.height };
const hexRecord = createLandmarkRegistration(hex, hexImage, defaultRegistration);
hexRecord.structural = hexRecord.structural.map(({ x, y }, i) =>
  ({ x: x + 24 * Math.sin(i * 2), y: y + 13 * Math.cos(i * 2) }));

describe('continuous artwork mesh', () => {
  it.each([
    { label: 'guided grass square', reference: square, image: guided.image, record: makeSquareRecord(), registration: alignment },
    { label: 'rougher grass square', reference: square, image: grass.image, record: makeSquareRecord(grass), registration: defaultRegistration },
    { label: 'hex column', reference: hex, image: hexImage, record: hexRecord, registration: alignment },
  ])('pins the $label exactly and interpolates from the uniform placement', ({ reference, image, record, registration }) => {
    const mesh = requireMesh(buildContinuousMesh(record, reference, image, registration));
    const zero = sampleContinuousMesh(mesh, 0), full = sampleContinuousMesh(mesh, 1);
    const { left, top, sourceScale } = artworkFit(reference.frame, image, registration);
    expect(mesh.constraints).toHaveLength(record.targets.length);
    for (const [i, index] of mesh.constraints.entries()) {
      const source = record.structural[i];
      const start = { x: left + source.x * sourceScale, y: top + source.y * sourceScale };
      expect(zero.vertices[index]).toEqual(start);
      expect(full.vertices[index]).toEqual(record.targets[i].destination);
      expectPoint(full.mapSource(full.vertices[index].x, full.vertices[index].y), source);
    }
    for (const strength of [.01, .37, .82]) {
      const sample = sampleContinuousMesh(mesh, strength);
      for (let i = 0; i < zero.vertices.length; i++) {
        expectPoint(sample.vertices[i], mix(zero.vertices[i], full.vertices[i], strength));
      }
    }
    const outsideHull = { x: 2, y: 3 };
    expectPoint(zero.mapSource(left + outsideHull.x * sourceScale, top + outsideHull.y * sourceScale), outsideHull);
  });

  it('covers the whole original rectangle, including moved image-edge pins, without sampling the expanded rim', () => {
    const record = makeSquareRecord();
    const back = record.structural.findIndex(p => p.y === guided.landmarks['top-back'].y);
    record.structural = record.structural.map((p, i) => i === back ? { x: p.x, y: 0 } : p);
    const mesh = requireMesh(buildContinuousMesh(record, square, guided.image, defaultRegistration));
    const { width, height } = guided.image;
    const full = sampleContinuousMesh(mesh, 1);
    const target = record.targets[back].destination;
    expectPoint(full.mapSource(target.x, target.y), record.structural[back]);

    for (const strength of [0, .13, .5, .99, 1]) {
      const sample = sampleContinuousMesh(mesh, strength);
      for (let j = 0; j <= 12; j++) for (let i = 0; i <= 16; i++) {
        const source = { x: i * width / 16, y: j * height / 12 };
        const placed = forward(mesh, sample.vertices, source);
        expectPoint(sample.mapSource(placed.x, placed.y), source);
      }
      for (const p of [{ x: -1, y: height / 2 }, { x: width + 1, y: height / 2 }, { x: width / 2, y: height + 1 }]) {
        const placed = forward(mesh, sample.vertices, p);
        expect(sample.mapSource(placed.x, placed.y)).toBeUndefined();
      }
    }
    expect(full.mapSource(NaN, 0)).toBeUndefined();
    expect(full.mapSource(-1e6, 0)).toBeUndefined();
  });

  it('honors off-image structural guides without treating them as artwork', () => {
    const record = makeSquareRecord();
    const back = record.structural.findIndex(p => p.y === guided.landmarks['top-back'].y);
    record.structural = record.structural.map((p, i) => i === back ? { x: p.x, y: -4 } : p);
    const mesh = requireMesh(buildContinuousMesh(record, square, guided.image, defaultRegistration));
    const full = sampleContinuousMesh(mesh, 1);
    const target = record.targets[back].destination;
    expect(full.vertices[mesh.constraints[back]]).toEqual(target);
    expect(full.mapSource(target.x, target.y)).toBeUndefined();
  });

  it.each([
    { reference: square, record: makeSquareRecord(), image: guided.image },
    { reference: hex, record: hexRecord, image: hexImage },
  ])('keeps every $reference.scene.topology structural edge straight and shared, including both rear edges',
    ({ reference, record, image }) => {
      const material = [.31, .45, .6].map((x, i) =>
        ({ id: `trace-${i}`, point: { x: x * image.width, y: (.65 + (i === 1 ? .07 : 0)) * image.height } }));
      const mesh = requireMesh(buildContinuousMesh({ ...record, material }, reference, image, alignment));
      const incidence = new Map<string, number>();
      const key = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
      for (const [a, b, c] of mesh.triangles) for (const [i, j] of [[a, b], [b, c], [c, a]]) {
        incidence.set(key(i, j), (incidence.get(key(i, j)) ?? 0) + 1);
      }
      const samples = [.28, .71, 1].map(t => sampleContinuousMesh(mesh, t));
      for (const [a, b] of record.edges) {
        const [p, q] = [record.structural[a], record.structural[b]];
        const [i, j] = [mesh.constraints[a], mesh.constraints[b]];
        const parameter = (point: Point) => ((point.x - p.x) * (q.x - p.x) + (point.y - p.y) * (q.y - p.y)) / length(p, q) ** 2;
        const chain = mesh.source.map((point, index) => ({ index, t: parameter(point), point })).filter(({ t, point }) =>
          t >= -1e-8 && t <= 1 + 1e-8 && Math.abs(area(p, q, point)) < 1e-6).sort((a, b) => a.t - b.t);
        expect(chain.length).toBeGreaterThan(2);
        expect([chain[0].index, chain[chain.length - 1].index]).toEqual([i, j]);
        for (let k = 1; k < chain.length; k++) {
          expect(incidence.get(key(chain[k - 1].index, chain[k].index))).toBe(2);
        }
        for (const { vertices, mapSource } of samples) {
          // Sample between mesh vertices, not only directly on the pins.
          for (let k = 1; k <= 31; k++) {
            const t = k / 32;
            const placed = mix(vertices[i], vertices[j], t);
            expectPoint(mapSource(placed.x, placed.y), mix(p, q, t));
          }
        }
      }
    });

  it('forms a connected disk with no folds at any strength or cracks at shared edges', () => {
    const mesh = requireMesh(buildContinuousMesh(makeSquareRecord(), square, guided.image, alignment));
    const zero = sampleContinuousMesh(mesh, 0), half = sampleContinuousMesh(mesh, .5), full = sampleContinuousMesh(mesh, 1);
    const edges = new Map<string, { a: number; b: number; opposite: number[] }>();
    for (const [a, b, c] of mesh.triangles) {
      const twiceArea = (vertices: readonly Point[]) => area(vertices[a], vertices[b], vertices[c]);
      const d0 = twiceArea(zero.vertices), dm = twiceArea(half.vertices), d1 = twiceArea(full.vertices);
      expect(Math.min(d0, d1)).toBeGreaterThan(0);
      // Reconstruct the quadratic independently from three samples and verify its turning point.
      const quadratic = 2 * (d0 + d1 - 2 * dm), linear = d1 - d0 - quadratic;
      const t = -linear / (2 * quadratic);
      if (quadratic > 0 && t > 0 && t < 1) expect(d0 + linear * t + quadratic * t * t).toBeGreaterThan(0);
      for (const [p, q, r] of [[a, b, c], [b, c, a], [c, a, b]]) {
        const key = `${Math.min(p, q)}:${Math.max(p, q)}`;
        if (!edges.has(key)) edges.set(key, { a: p, b: q, opposite: [] });
        edges.get(key)!.opposite.push(r);
      }
    }
    const reached = new Set([0]);
    while (true) {
      const before = reached.size;
      for (const { a, b } of edges.values()) {
        if (reached.has(a) || reached.has(b)) { reached.add(a); reached.add(b); }
      }
      if (reached.size === before) break;
    }
    expect(reached.size).toBe(zero.vertices.length);
    expect(zero.vertices.length - edges.size + mesh.triangles.length).toBe(1);
    expect([...edges.values()].filter(edge => edge.opposite.length === 1)).toHaveLength(4);
    for (const { a, b, opposite } of edges.values()) {
      if (opposite.length === 1) {
        expect(full.vertices[a]).toEqual(zero.vertices[a]);
        expect(full.vertices[b]).toEqual(zero.vertices[b]);
        continue;
      }
      expect(opposite).toHaveLength(2);
      const origin = mix(mesh.source[a], mesh.source[b], .39);
      if (!(origin.x > 1 && origin.x < guided.image.width - 1 && origin.y > 1 && origin.y < guided.image.height - 1)) continue;
      for (const sample of [half, full]) {
        const onEdge = mix(sample.vertices[a], sample.vertices[b], .39);
        expectPoint(sample.mapSource(onEdge.x, onEdge.y), origin);
        for (const side of opposite) {
          const next = mix(onEdge, sample.vertices[side], 1e-6);
          expectPoint(sample.mapSource(next.x, next.y), mix(origin, mesh.source[side], 1e-6));
        }
      }
    }
  });

  it('forward-maps a curved material trace and reduces relative distortion without pinning it', () => {
    const record = makeSquareRecord(grass);
    const points = [{ x: 64, y: 238 }, { x: 126, y: 270 }, { x: 185, y: 281 }, { x: 244, y: 301 },
      { x: 309, y: 276 }, { x: 367, y: 266 }, { x: 419, y: 236 }];
    const material = points.map((point, i) => ({ id: `trace-${i}`, point }));
    const mesh = requireMesh(buildContinuousMesh({ ...record, material }, square, grass.image, defaultRegistration));
    const bare = requireMesh(buildContinuousMesh(record, square, grass.image, defaultRegistration));
    const zero = sampleContinuousMesh(mesh, 0), half = sampleContinuousMesh(mesh, .5), full = sampleContinuousMesh(mesh, 1);
    const bareFull = sampleContinuousMesh(bare, 1);
    const unprotected = points.map(p => forward(bare, bareFull.vertices, p));
    const relativeError = (trace: readonly Point[]) => trace.slice(1).reduce((sum, p, i) =>
      sum + length({ x: p.x - trace[i].x, y: p.y - trace[i].y },
        { x: zero.material[i + 1].x - zero.material[i].x, y: zero.material[i + 1].y - zero.material[i].y }), 0);
    expect(full.material).toHaveLength(points.length);
    expect(relativeError(full.material)).toBeLessThan(relativeError(unprotected) * .9);
    expect(full.material.some((p, i) => length(p, zero.material[i]) > 1)).toBe(true);
    expect(Math.abs(area(full.material[0], full.material[3], full.material[6])))
      .toBeGreaterThan(.5 * Math.abs(area(zero.material[0], zero.material[3], zero.material[6])));
    for (const [i, p] of full.material.entries()) {
      expectPoint(full.mapSource(p.x, p.y), points[i]);
      expectPoint(half.material[i], mix(zero.material[i], p, .5));
    }
  });

  it('reports invalid input and rejects a collapsed intermediate even with distinct endpoint pins', () => {
    const image = guided.image, record = makeSquareRecord();
    const build = (r = record, i = image, fit = defaultRegistration) => buildContinuousMesh(r, square, i, fit);
    expect(build(record, { ...image, width: 0 }).error).toMatch(/dimensions/);
    expect(build(record, image, { ...defaultRegistration, scale: Infinity }).error).toMatch(/registration/);
    expect(build({ ...record, structural: [] }).error).toMatch(/structural/);
    expect(build({ ...record, material: [{ id: 'outside', point: { x: -1, y: 0 } }] }).error).toMatch(/trace/);
    expect(build({ ...record, edges: [[0, record.targets.length]] }).error).toMatch(/structural edge/i);
    expect(build({ ...record, structural: record.structural.map(p => p === record.structural[0] ? record.structural[1] : p) })
      .error).toMatch(/coincide/);

    const { left, top, sourceScale } = artworkFit(square.frame, image, defaultRegistration);
    // A half turn has the same winding as the destination, but all hard pins collide at t = 0.5.
    const rotated = record.targets.map(({ destination: p }) =>
      ({ x: (square.frame.width - p.x - left) / sourceScale, y: (square.frame.height - p.y - top) / sourceScale }));
    expect(build({ ...record, structural: rotated }).error).toMatch(/fold|collapse/);
  });
});
