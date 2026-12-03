import { describe, expect, it, vi } from 'vitest';
import {
  addressId, anchor, arrangementWater, buildElevatedArrangement, buildIsolatedColumn, orthographicProjection, SQUARE_SIDE,
  type Cell, type Face, type Point, type Scene, type Vertex,
} from '../src/geometry-lab/geometry';
import { createLandmarkMesh, isValidLandmarkMapping, landmarkMapping } from '../src/geometry-lab/landmarks';
import {
  createArtworkProjection, createProjectionReference, defaultRegistration, type ProjectionImage,
} from '../src/geometry-lab/projection';
import { framePoint, rasterFacePoints, rasterize, referenceFrame } from '../src/geometry-lab/reference';

const originId = '0,0';
const square = buildElevatedArrangement('square', 'single', .75, new Map());
const reference = createProjectionReference(square, originId);
const topOf = (scene: Scene, id = originId) => scene.faces.find(face => face.cellId === id && face.kind === 'top')!;
const sample = (projection: NonNullable<ReturnType<typeof createArtworkProjection>>, face: Face, point: Vertex) =>
  projection.sample(face, point.x, point.y, point.z);
const lerp = (a: Point, b: Point, t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
const area = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const expectPoint = (actual: Point | undefined, expected: Point) => {
  expect(actual?.x).toBeCloseTo(expected.x, 9);
  expect(actual?.y).toBeCloseTo(expected.y, 9);
};
const { width, height } = reference.frame;

describe('canonical square artwork landmark mesh', () => {
  it('uses exactly the seven shared tile-local vertices of the fixed top and visible walls, with stable IDs', () => {
    const terrain = buildElevatedArrangement('square', 'pair', 1.5, new Map([[originId, 8], ['1,0', 2]]));
    const stamp = createProjectionReference(terrain, '1,0');
    const mesh = createLandmarkMesh(stamp, { width, height })!;
    const half = SQUARE_SIDE / 2;
    expect(mesh.landmarks.map(({ id }) => id)).toEqual([
      'top-back', 'top-right', 'top-front', 'top-left', 'base-right', 'base-front', 'base-left',
    ]);
    expect(mesh.landmarks.map(({ vertex }) => vertex)).toEqual([
      { x: -half, y: -half, z: 0 }, { x: half, y: -half, z: 0 }, { x: half, y: half, z: 0 },
      { x: -half, y: half, z: 0 }, { x: half, y: -half, z: -stamp.depth },
      { x: half, y: half, z: -stamp.depth }, { x: -half, y: half, z: -stamp.depth },
    ]);
    const visible = stamp.scene.faces.filter(face => rasterFacePoints(face, stamp.frame));
    expect(visible.map(face => face.kind)).toEqual(['top', 'side', 'side']);
    expect(mesh.triangles).toHaveLength(6);
    for (const face of visible) {
      const indices = mesh.landmarks.flatMap(({ vertex }, i) => face.vertices.some(v =>
        v.x === vertex.x && v.y === vertex.y && v.z === vertex.z) ? [i] : []);
      expect(indices).toHaveLength(4);
      const tiles = mesh.triangles.filter(tri => tri.every(i => indices.includes(i)));
      expect(tiles).toHaveLength(2);
      const facePoints = rasterFacePoints(face, stamp.frame)!;
      const triangleArea = tiles.reduce((sum, tri) => {
        const [a, b, c] = tri.map(i => mesh.landmarks[i].destination);
        return sum + area(a, b, c);
      }, 0);
      expect(triangleArea).toBeCloseTo(area(facePoints[0], facePoints[1], facePoints[2]) +
        area(facePoints[0], facePoints[2], facePoints[3]), 8);
    }
    for (const { destination, vertex, label } of mesh.landmarks) {
      expect(label).toBeTruthy();
      expectPoint(destination, framePoint(vertex, stamp.frame));
    }
    expect(createLandmarkMesh(reference, { width, height })!.landmarks.map(({ id }) => id))
      .toEqual(mesh.landmarks.map(({ id }) => id));
  });

  it('has a valid, movable, neutral aspect fit even for wide and tall images, but excludes hex and zero depth', () => {
    const zero = buildElevatedArrangement('square', 'single', 0, new Map());
    const hex = buildElevatedArrangement('hex', 'single', .75, new Map());
    expect(createLandmarkMesh(createProjectionReference(zero, originId), { width, height })).toBeUndefined();
    expect(createLandmarkMesh(createProjectionReference(hex, originId), { width, height })).toBeUndefined();
    expect(createLandmarkMesh(reference, { width: 0, height })).toBeUndefined();
    expect(createLandmarkMesh(reference, { width, height: Infinity })).toBeUndefined();
    for (const image of [{ width: 8192, height: 1 }, { width: 1, height: 8192 }, { width, height }]) {
      const mesh = createLandmarkMesh(reference, image)!;
      const scale = Math.min(width / image.width, height / image.height);
      expect(isValidLandmarkMapping(mesh, mesh.initial)).toBe(true);
      const mapped = landmarkMapping(mesh, mesh.initial);
      for (const [i, { destination: { x, y } }] of mesh.landmarks.entries()) {
        expectPoint(mesh.initial[i], { x: (x - width / 2) / scale + image.width / 2,
          y: (y - height / 2) / scale + image.height / 2 });
        expectPoint(mapped(x, y), mesh.initial[i]);
      }
      if (image.width !== width) {
        expect(mesh.initial.some(p => p.x < 0 || p.y < 0 || p.x >= image.width || p.y >= image.height)).toBe(true);
      }
      const moved = mesh.initial.map((p, i) => i === 0 ? lerp(p, mesh.initial[2], .025) : p);
      expect(isValidLandmarkMapping(mesh, moved)).toBe(true);
    }
  });

  it('maps editable vertices and triangle interiors affinely with continuity across all shared edges', () => {
    const mesh = createLandmarkMesh(reference, { width, height })!;
    const destination = mesh.landmarks.map(landmark => landmark.destination);
    const source = mesh.initial.map(({ x, y }, i) => ({ x: x + i * 2, y: y + (i % 3) * 7 }));
    expect(isValidLandmarkMapping(mesh, source)).toBe(true);
    const mapped = landmarkMapping(mesh, source);
    for (const [i, { x, y }] of destination.entries()) expectPoint(mapped(x, y), source[i]);
    let sharedEdges = 0;
    const average = (a: Point, b: Point, c: Point) => lerp(lerp(a, b, .5), c, 1 / 3);
    for (const [i, j, k] of mesh.triangles) {
      const middle = average(destination[i], destination[j], destination[k]);
      expectPoint(mapped(middle.x, middle.y), average(source[i], source[j], source[k]));
      for (const [a, b, c] of [[i, j, k], [j, k, i], [k, i, j]]) {
        const adjacent = mesh.triangles.find(tri => tri.includes(a) && tri.includes(b) && !tri.includes(c));
        if (!adjacent || a > b) continue;
        sharedEdges++;
        const midpoint = lerp(destination[a], destination[b], .5);
        const expected = lerp(source[a], source[b], .5);
        expectPoint(mapped(midpoint.x, midpoint.y), expected);
        for (const side of [c, adjacent.find(v => v !== a && v !== b)!]) {
          const across = lerp(midpoint, destination[side], .001);
          expectPoint(mapped(across.x, across.y), lerp(expected, source[side], .001));
        }
      }
    }
    expect(sharedEdges).toBe(6);
    expect(mapped(0, 0)).toBeUndefined();
    expect(mapped(NaN, 0)).toBeUndefined();
    expect(mapped(Number.MAX_VALUE, Number.MAX_VALUE)).toBeUndefined();
    const saved = { ...source[0] };
    source[0].x += 50;
    expectPoint(mapped(destination[0].x, destination[0].y), saved);
  });

  it('rejects reflections, collapsed/sliver triangles, impossible coordinates, and a crossing with all local windings intact', () => {
    const mesh = createLandmarkMesh(reference, { width, height })!;
    const initial = mesh.initial;
    const [a, b, c] = mesh.triangles[0];
    const replaced = (index: number, point: Point) => initial.map((p, i) => i === index ? point : p);
    for (const invalid of [
      initial.slice(1), initial.map(({ x, y }) => ({ x: -x, y })),
      replaced(c, lerp(initial[a], initial[b], .5)),
      replaced(c, lerp(lerp(initial[a], initial[b], .5), initial[c], 1e-10)),
      replaced(0, { x: NaN, y: 0 }), replaced(0, { x: 0, y: Infinity }),
      initial.map(p => ({ ...p, x: p.x + 1e10 })),
    ]) {
      expect(isValidLandmarkMapping(mesh, invalid)).toBe(false);
    }
    const crossed = [...initial];
    const hub = initial[2];
    // The boundary winds twice around the hub. Local winding checks alone accept every triangle.
    for (const [step, i] of [0, 1, 4, 5, 6, 3].entries()) {
      const angle = step * 115 * Math.PI / 180;
      crossed[i] = { x: hub.x + 100 * Math.cos(angle), y: hub.y + 100 * Math.sin(angle) };
    }
    for (const [i, j, k] of mesh.triangles) {
      expect(area(crossed[i], crossed[j], crossed[k])).toBeGreaterThan(0);
    }
    expect(isValidLandmarkMapping(mesh, crossed)).toBe(false);
    expect(landmarkMapping(mesh, crossed)(mesh.landmarks[a].destination.x, mesh.landmarks[a].destination.y)).toBeUndefined();
  });
});

describe('optional Geometry Lab projection landmark sampler', () => {
  it('leaves rigid projection unchanged and samples corrected original pixels independently of registration', () => {
    const image: ProjectionImage = { width: 8, height: 2, rgba: new Uint8ClampedArray(8 * 2 * 4) };
    const face = topOf(square);
    const point = { x: .28, y: -.22, z: 0 };
    const canonical = framePoint(point, reference.frame);
    const rigid = createArtworkProjection(reference, image, defaultRegistration, square, originId)!;
    const sourceScale = Math.min(width / image.width, height / image.height);
    const sx = (canonical.x - width / 2) / sourceScale + image.width / 2;
    const sy = (canonical.y - height / 2) / sourceScale + image.height / 2;
    expect(sample(rigid, face, point)).toBe((Math.floor(sy) * image.width + Math.floor(sx)) * 4);
    const mesh = createLandmarkMesh(reference, image)!;
    const normal = createArtworkProjection(reference, image, defaultRegistration, square, originId, landmarkMapping(mesh, mesh.initial))!;
    expect(sample(normal, face, point)).toBe(sample(rigid, face, point));
    const map = vi.fn((_x: number, _y: number) => ({ x: 1.9, y: .9 }));
    const registration = { x: 1, y: -1, scale: .25 };
    const corrected = createArtworkProjection(reference, image, registration, square, originId, map)!;
    expect(sample(createArtworkProjection(reference, image, registration, square, originId)!, face, point)).toBe(-1);
    expect(sample(corrected, face, point)).toBe(4);
    expectPoint({ x: map.mock.calls[0][0], y: map.mock.calls[0][1] }, canonical);
    for (const result of [undefined, { x: -1, y: 0 }, { x: image.width, y: 0 }, { x: NaN, y: 0 }]) {
      const fallback = createArtworkProjection(reference, image, defaultRegistration, square, originId, () => result)!;
      expect(sample(fallback, face, point)).toBe(-1);
    }
  });

  it('retains captured/current occlusion, follows the elevated tile, and refuses new depth and back faces', () => {
    const blocked = buildElevatedArrangement('square', 'pair', .75, new Map([['1,0', 8]]));
    const flat = buildElevatedArrangement('square', 'pair', .75, new Map());
    const stamp = createProjectionReference(blocked, originId);
    const image = { width: 1, height: 1, rgba: new Uint8ClampedArray([243, 35, 177, 255]) };
    const mesh = createLandmarkMesh(reference, image)!;
    const edited = mesh.initial.map(p => ({ x: p.x * .25 + .375, y: p.y * .25 + .375 }));
    const warp = landmarkMapping(mesh, edited);
    const mapping = vi.fn(warp);
    for (const [capture, current] of [[stamp, flat], [reference, blocked]] as const) {
      const corrected = createArtworkProjection(capture, image, defaultRegistration, current, originId, mapping)!;
      mapping.mockClear();
      expect(sample(corrected, topOf(current), { x: 1.1, y: 0, z: 0 })).toBe(-1);
      expect(mapping).not.toHaveBeenCalled();
      expect(sample(corrected, topOf(current), { x: -1.05, y: .8, z: 0 })).toBe(0);
    }
    const raised = buildElevatedArrangement('square', 'pair', .75, new Map([[originId, 4]]));
    const exposed = raised.faces.find(face => face.kind === 'side' && face.edgeId === '0,0|1,0')!;
    const previouslyFlat = createArtworkProjection(createProjectionReference(flat, originId), image,
      defaultRegistration, raised, originId, mapping)!;
    expect(sample(previouslyFlat, exposed, { x: SQUARE_SIDE / 2, y: 0, z: .75 })).toBe(-1);

    const target: Cell = { address: { i: 2, j: -1 }, level: 4, material: 'clay' };
    const id = addressId(target.address);
    const terrain: Scene = { topology: 'square', cells: [target], water: false, faces: buildIsolatedColumn('square', target, -2) };
    const moved = createArtworkProjection(reference, image, defaultRegistration, terrain, id, mapping)!;
    const still = createArtworkProjection(reference, image, defaultRegistration, square, originId, mapping)!;
    const offset = anchor('square', target);
    const [beforeSide, afterSide] = [square, terrain].map(scene => scene.faces.find(face => face.kind === 'side' &&
      face.vertices.every(v => v.x > (scene === square ? 0 : offset.x)))!);
    const local = { x: SQUARE_SIDE / 2, y: 0, z: -.25 };
    const world = { x: local.x + offset.x, y: local.y + offset.y, z: local.z + offset.z };
    expect(sample(still, beforeSide, local)).toBe(0);
    expect(sample(moved, afterSide, world)).toBe(0);
    const back = terrain.faces.find(face => face.kind === 'side' && face.vertices.every(v => v.x < offset.x))!;
    mapping.mockClear();
    expect(sample(moved, afterSide, { ...world, z: offset.z - reference.depth - .1 })).toBe(-1);
    expect(sample(moved, back, { ...world, x: offset.x - SQUARE_SIDE / 2 })).toBe(-1);
    expect(mapping).not.toHaveBeenCalled();
  });

  it('changes only the painted color, preserving source alpha, clay fallback, water, and geometry ownership', () => {
    const image = { width: 1, height: 1, rgba: new Uint8ClampedArray([243, 35, 177, 128]) };
    const camera = orthographicProjection(230, 60);
    const frame = referenceFrame([square], 'oblique', 16);
    const before = structuredClone(square);
    const clay = rasterize(square, frame, 'oblique', camera.project);
    const draw = (source: ProjectionImage, warp: (x: number, y: number) => Point | undefined) => {
      const projection = createArtworkProjection(reference, source, defaultRegistration, square, originId, warp)!;
      return rasterize(square, frame, 'oblique', camera.project, projection);
    };
    const mesh = createLandmarkMesh(reference, image)!;
    const edited = mesh.initial.map(p => lerp({ x: .5, y: .5 }, p, .25));
    const warp = landmarkMapping(mesh, edited);
    const painted = draw(image, warp);
    const transparent = draw({ ...image, rgba: new Uint8ClampedArray([243, 35, 177, 0]) }, warp);
    expect(painted.owner).toEqual(clay.owner);
    expect(painted.rgba).not.toEqual(clay.rgba);
    expect(transparent.rgba).toEqual(clay.rgba);
    expect(draw(image, () => undefined).rgba).toEqual(clay.rgba);
    expect(draw(image, () => ({ x: 0, y: 1 })).rgba).toEqual(clay.rgba);
    const center = framePoint({ x: 0, y: 0, z: 0 }, frame, 'oblique', camera.project);
    const mid = 4 * (Math.floor(center.y) * frame.width + Math.floor(center.x));
    expect([...painted.rgba.subarray(mid, mid + 4)]).toEqual([220, 104, 164, 255]);
    expect([...image.rgba]).toEqual([243, 35, 177, 128]);
    expect(square).toEqual(before);

    const submerged = buildElevatedArrangement('square', 'single', .75, new Map([[originId, -3]]));
    const wet = { ...submerged, water: true, faces: [...submerged.faces, ...arrangementWater(submerged)] };
    const plan = referenceFrame([wet], 'plan', 16);
    const wetPaint = createArtworkProjection(reference, image, defaultRegistration, wet, originId, warp)!;
    const wetRaster = rasterize(wet, plan, 'plan', undefined, wetPaint);
    const wetCenter = framePoint({ x: 0, y: 0, z: -.75 }, plan, 'plan');
    const wetMid = 4 * (Math.floor(wetCenter.y) * plan.width + Math.floor(wetCenter.x));
    expect([...wetRaster.rgba.subarray(wetMid, wetMid + 4)]).toEqual([159, 124, 164, 255]);
    expect(wetRaster.owner).toEqual(rasterize(wet, plan, 'plan').owner);
  });
});
