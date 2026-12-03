import { crc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  addressId, anchor, arrangementWater, buildElevatedArrangement, buildIsolatedColumn, inverse,
  orthographicProjection, project, type Cell, type Face, type Scene, type Topology, type Vertex,
} from '../src/geometry-lab/geometry';
import { pickTop } from '../src/geometry-lab/elevation-view';
import {
  createArtworkProjection, createProjectionReference, defaultRegistration, exportProjectionReference, isolatedProjectionReference, type ProjectionImage,
} from '../src/geometry-lab/projection';
import { CLIP_ALLOWED, CLIP_REJECTED, framePoint, rasterize, referenceFrame, type Raster } from '../src/geometry-lab/reference';

const originId = '0,0';
const art: ProjectionImage = { width: 1, height: 1, rgba: new Uint8ClampedArray([243, 35, 177, 255]) };
const sampleColor = (result: Raster, x: number, y: number) => {
  const i = 4 * (Math.floor(y) * result.width + Math.floor(x));
  return [...result.rgba.subarray(i, i + 4)];
};
const topOf = (scene: Scene, id: string) => scene.faces.find(face => face.cellId === id && face.kind === 'top')!;
const midSide = (face: Face, z: number): Vertex => ({
  x: (face.vertices[0].x + face.vertices[1].x) / 2,
  y: (face.vertices[0].y + face.vertices[1].y) / 2,
  z,
});
const sourceAt = (sampler: NonNullable<ReturnType<typeof createArtworkProjection>>, face: Face, { x, y, z }: Vertex) =>
  sampler.sample(face, x, y, z);

function decodeRgbaPng(bytes: Buffer) {
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = new Map<string, Buffer>();
  for (let i = 8; i < bytes.length;) {
    const length = bytes.readUInt32BE(i);
    const end = i + 8 + length;
    expect(crc32(bytes.subarray(i + 4, end))).toBe(bytes.readUInt32BE(end));
    chunks.set(bytes.toString('ascii', i + 4, i + 8), bytes.subarray(i + 8, end));
    i += length + 12;
  }
  const header = chunks.get('IHDR')!;
  expect([...header.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
  expect(chunks.get('IEND')).toHaveLength(0);
  const width = header.readUInt32BE(0), height = header.readUInt32BE(4);
  const scanlines = inflateSync(chunks.get('IDAT')!);
  const row = width * 4 + 1;
  expect(scanlines).toHaveLength(height * row);
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(scanlines[y * row]).toBe(0);
    scanlines.copy(rgba, y * (row - 1), y * row + 1, (y + 1) * row);
  }
  return { width, height, rgba };
}

describe('canonical tile-local image projection', () => {
  it('distinguishes projection permission, partial alpha and artwork clipped by a shallow wall', () => {
    const terrain = buildElevatedArrangement('square', 'single', .25, new Map());
    const reference = isolatedProjectionReference('square', .50);
    const row = [150, 70, 50, 0, 130, 120, 10, 128, 150, 70, 50, 255];
    const source = { width: 3, height: 3, rgba: new Uint8ClampedArray([...row, ...row, ...row]) };
    const sampler = createArtworkProjection(reference, source, { x: 0, y: 0, scale: 1.5 }, terrain, originId)!;
    const frame = referenceFrame([reference.scene]);
    const clay = rasterize(terrain, frame);
    const normal = rasterize(terrain, frame, 'oblique', undefined, sampler);
    const active = rasterize(terrain, frame, 'oblique', undefined, sampler, { artwork: true, clipping: true });
    const transparent = rasterize(terrain, frame, 'oblique', undefined, sampler, { artwork: true, clipping: true, opacity: 0 });
    expect(active.rgba).toEqual(normal.rgba);
    expect(transparent.rgba).toEqual(clay.rgba);
    expect(transparent.owner).toEqual(normal.owner);
    expect(transparent.sourceAlpha).toEqual(active.sourceAlpha);
    expect(transparent.clip).toEqual(active.clip);
    expect(active.clip?.some((clip, i) => clip === CLIP_ALLOWED && active.sourceAlpha?.[i] === 128)).toBe(true);
    expect(active.clip?.some((clip, i) => clip === CLIP_ALLOWED && active.sourceAlpha?.[i] === 0)).toBe(true);
    expect(active.clip?.some((clip, i) => clip === CLIP_REJECTED && active.owner[i] === -1)).toBe(true);
  });

  it('records submerged ownership without changing water color or replacing the terrain face', () => {
    const terrain = buildElevatedArrangement('square', 'pair', .5, new Map([[originId, -1]]));
    const scene = { ...terrain, water: true, faces: [...terrain.faces, ...arrangementWater(terrain)] };
    const frame = referenceFrame([scene]);
    const baseline = rasterize(scene, frame);
    const observed = rasterize(scene, frame, 'oblique', undefined, undefined, { ownership: true });
    expect(observed.rgba).toEqual(baseline.rgba);
    expect(observed.owner).toEqual(baseline.owner);
    expect(observed.submerged?.some((submerged, i) => !!submerged &&
      scene.faces[observed.owner[i]]?.kind === 'top' && scene.faces[observed.owner[i]]?.cellId === originId)).toBe(true);
    expect(observed.owner.every(index => scene.faces[index]?.kind !== 'water')).toBe(true);
  });

  it.each(['square', 'hex'] as const)('exports the isolated %s column from foundation to top as a true RGBA PNG', async topology => {
    const flat = buildElevatedArrangement(topology, 'pair', 0, new Map());
    const selected = flat.cells[1];
    const selectedId = addressId(selected.address);
    const terrain = buildElevatedArrangement(topology, 'pair', 1.5, new Map([[originId, -8], [selectedId, 8]]));
    const reference = createProjectionReference(terrain, selectedId);
    expect(reference.depth).toBe(5.5);
    expect(reference.scene.water).toBe(false);
    expect(reference.scene.faces).toHaveLength(topology === 'square' ? 5 : 7);
    expect(new Set(reference.scene.faces.map(face => face.cellId))).toEqual(new Set([originId]));
    const vertices = reference.scene.faces.flatMap(face => face.vertices);
    expect(new Set(vertices.map(v => v.z))).toEqual(new Set([0, -5.5]));
    const points = vertices.map(vertex => framePoint(vertex, reference.frame));
    const { width, height } = reference.frame;
    expect(Math.max(width, height)).toBe(1024);
    for (const margin of [
      Math.min(...points.map(p => p.x)), width - Math.max(...points.map(p => p.x)),
      Math.min(...points.map(p => p.y)), height - Math.max(...points.map(p => p.y)),
    ]) {
      expect(margin).toBeGreaterThanOrEqual(24 - 1e-8);
      expect(margin).toBeLessThan(24.5 + 1e-8);
    }

    const png = await exportProjectionReference(reference);
    expect(png.type).toBe('image/png');
    const decoded = decodeRgbaPng(Buffer.from(await png.arrayBuffer()));
    expect([decoded.width, decoded.height]).toEqual([width, height]);
    expect([...decoded.rgba.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    const expected = rasterize(reference.scene, reference.frame);
    const center = framePoint({ x: 0, y: 0, z: 0 }, reference.frame);
    expect(sampleColor(expected, center.x, center.y)).toEqual([197, 174, 151, 255]);
    expect(decoded.rgba.compare(Buffer.from(expected.rgba))).toBe(0);
  });

  it('uses the entire source with uniform aspect fit, centered scaling and in-plane translation', () => {
    const terrain = buildElevatedArrangement('square', 'single', 0, new Map());
    const reference = createProjectionReference(terrain, originId);
    const { frame } = reference;
    const image: ProjectionImage = { width: 8, height: 2, rgba: new Uint8ClampedArray(8 * 2 * 4).fill(255) };
    const original = image.rgba.slice();
    const point = inverse({ x: (frame.width * .55 - frame.origin.x) / frame.pixelsPerUnit,
      y: (frame.height * .52 - frame.origin.y) / frame.pixelsPerUnit }, 0);
    const read = (x: number, y: number, scale: number) => sourceAt(
      createArtworkProjection(reference, image, { x, y, scale }, terrain, originId)!, topOf(terrain, originId), point);
    expect(read(0, 0, 1)).toBe((8 + 4) * 4);
    expect(read(.25, 0, 1)).toBe((8 + 2) * 4);
    expect(read(0, 0, .30)).toBe((8 + 5) * 4);
    expect(read(0, .5, 1)).toBe(-1);
    expect(image.rgba).toEqual(original);
  });

  it.each(['square', 'hex'] as const)('keeps %s mapping locked to the moving top center and refuses uncaptured depth or backfaces', topology => {
    const terrain = buildElevatedArrangement(topology, 'single', .75, new Map());
    const reference = createProjectionReference(terrain, originId);
    const fullSource = { ...art, width: 2, height: 2, rgba: new Uint8ClampedArray(16).fill(255) };
    const before = createArtworkProjection(reference, fullSource, defaultRegistration, terrain, originId)!;
    const face = terrain.faces.find(face => face.kind === 'side' && sourceAt(before, face, midSide(face, -.25)) >= 0)!;
    expect(face).toBeDefined();
    const probe = midSide(face, -.25);
    const cell: Cell = { address: { i: 2, j: -1 }, level: 4, material: 'clay' };
    const movedId = addressId(cell.address);
    const moved: Scene = { topology, cells: [cell], water: false, faces: buildIsolatedColumn(topology, cell, -1) };
    const after = createArtworkProjection(reference, fullSource, defaultRegistration, moved, movedId)!;
    const offset = anchor(topology, cell);
    const movedFace = moved.faces[terrain.faces.indexOf(face)];
    expect(sourceAt(after, movedFace, midSide(movedFace, offset.z + probe.z))).toBe(sourceAt(before, face, probe));
    expect(sourceAt(after, movedFace, midSide(movedFace, offset.z - 1))).toBe(-1);
    const rear = moved.faces.find(candidate => candidate.kind === 'side' &&
      sourceAt(after, candidate, midSide(candidate, offset.z - .25)) === -1);
    expect(rear).toBeDefined();
  });

  it('rejects canonical occlusion at capture and after edits, plus side geometry newly exposed beside a neighbor', () => {
    const isolated = buildElevatedArrangement('square', 'single', .75, new Map());
    const flat = buildElevatedArrangement('square', 'pair', .75, new Map());
    const raisedNeighbor = buildElevatedArrangement('square', 'pair', .75, new Map([['1,0', 8]]));
    const raisedSelected = buildElevatedArrangement('square', 'pair', .75, new Map([[originId, 4]]));
    const isolatedReference = createProjectionReference(isolated, originId);
    const blockedReference = createProjectionReference(raisedNeighbor, originId);
    const frontProbe = { x: 1.1, y: 0, z: 0 };
    const openProbe = { x: -1.05, y: .8, z: 0 };
    for (const [reference, scene] of [[isolatedReference, raisedNeighbor], [blockedReference, flat]] as const) {
      const sampler = createArtworkProjection(reference, art, defaultRegistration, scene, originId)!;
      expect(sourceAt(sampler, topOf(scene, originId), frontProbe)).toBe(-1);
      expect(sourceAt(sampler, topOf(scene, originId), openProbe)).toBe(0);
    }
    const newlyExposed = raisedSelected.faces.find(face => face.kind === 'side' && face.edgeId === '0,0|1,0')!;
    const sideProbe = midSide(newlyExposed, .75);
    const flatReference = createProjectionReference(flat, originId);
    expect(sourceAt(createArtworkProjection(flatReference, art, defaultRegistration, raisedSelected, originId)!,
      newlyExposed, sideProbe)).toBe(-1);
    expect(sourceAt(createArtworkProjection(isolatedReference, art, defaultRegistration, raisedSelected, originId)!,
      newlyExposed, sideProbe)).toBe(0);
  });

  it('interpolates matching world points with either camera without recoloring losing depth fragments', () => {
    const terrain = buildElevatedArrangement('hex', 'pair', .25, new Map());
    const reference = createProjectionReference(terrain, originId);
    const { width, height } = reference.frame;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      rgba.set([x % 251, y % 251, 193, 255], (y * width + x) * 4);
    }
    const sampler = createArtworkProjection(reference, { width, height, rgba }, defaultRegistration, terrain, originId)!;
    for (const camera of [orthographicProjection(45, 40), orthographicProjection(222, 68)]) {
      const frame = referenceFrame([terrain], 'oblique', 32);
      const result = rasterize(terrain, frame, 'oblique', camera.project, sampler);
      const plain = rasterize(terrain, frame, 'oblique', camera.project);
      expect(result.owner).toEqual(plain.owner);
      const center = framePoint({ x: .1, y: .3, z: 0 }, frame, 'oblique', camera.project);
      const world = camera.inverse({
        x: (Math.floor(center.x) + .5 - frame.origin.x) / frame.pixelsPerUnit,
        y: (Math.floor(center.y) + .5 - frame.origin.y) / frame.pixelsPerUnit,
      }, 0);
      const pixel = framePoint(world, reference.frame);
      expect(sampleColor(result, center.x, center.y)).toEqual([Math.floor(pixel.x) % 251, Math.floor(pixel.y) % 251, 193, 255]);
      const neighbor = framePoint(anchor(terrain.topology, terrain.cells[1]), frame, 'oblique', camera.project);
      expect(sampleColor(result, neighbor.x, neighbor.y)).toEqual(sampleColor(plain, neighbor.x, neighbor.y));
    }

    const hidden = { ...terrain, faces: [
      topOf(terrain, originId),
      { ...topOf(terrain, originId), kind: 'character' as const, id: 'foreground',
        vertices: topOf(terrain, originId).vertices.map(p => ({ ...p, z: p.z + 1 })) },
    ] };
    let sampled = 0;
    rasterize(hidden, referenceFrame([hidden], 'plan', 8), 'plan', undefined, {
      ...sampler, sample: () => { sampled++; return 0; },
    });
    expect(sampled).toBe(0);
  });

  it('alpha-composites onto opaque clay, then blends water once while leaving picking unchanged', () => {
    const terrain = buildElevatedArrangement('square', 'single', .25, new Map([[originId, -3]]));
    const reference = createProjectionReference(terrain, originId);
    const wet = { ...terrain, water: true, faces: [...terrain.faces, ...arrangementWater(terrain), ...arrangementWater(terrain)] };
    const frame = referenceFrame([wet], 'plan', 32);
    const point = framePoint({ x: 0, y: 0, z: -.75 }, frame, 'plan');
    const mixed = { ...art, rgba: new Uint8ClampedArray([243, 35, 177, 128]) };
    const sampler = createArtworkProjection(reference, mixed, defaultRegistration, wet, originId)!;
    const composited = rasterize(wet, frame, 'plan', undefined, sampler);
    const unpainted = rasterize(wet, frame, 'plan');
    const dry = rasterize(terrain, frame, 'plan', undefined, sampler);
    expect(sampleColor(dry, point.x, point.y)).toEqual([220, 104, 164, 255]);
    expect(sampleColor(composited, point.x, point.y)).toEqual([159, 124, 164, 255]);
    expect(composited.owner).toEqual(unpainted.owner);
    expect(pickTop(wet, frame, point, vertex => ({ ...vertex, depth: vertex.z }))).toBe(originId);
    const transparent = { ...art, rgba: new Uint8ClampedArray([243, 35, 177, 0]) };
    const invisible = createArtworkProjection(reference, transparent, defaultRegistration, wet, originId);
    expect(rasterize(wet, frame, 'plan', undefined, invisible).rgba).toEqual(unpainted.rgba);
  });
});
