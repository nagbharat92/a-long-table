import type { Point, Vertex } from './geometry';
import { artworkFit, type ProjectionReference } from './projection';
import { EDGE_TOLERANCE, rasterFacePoints } from './reference';

type Triangle = readonly [number, number, number];
type Landmark = { id: string; label: string; destination: Point; vertex: Vertex };
export type LandmarkMesh = {
  landmarks: readonly Landmark[];
  triangles: readonly Triangle[];
  initial: readonly Point[];
};

const vertexKey = ({ x, y, z }: Vertex) => `${x},${y},${z}`;
const cross = (a: Point, b: Point, x: number, y: number) =>
  (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
const area = (a: Point, b: Point, c: Point) => cross(a, b, c.x, c.y);
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Destination coordinates are fixed canonical frame pixels; vertex coordinates are tile-local. */
export function createLandmarkMesh(
  reference: ProjectionReference, image: { width: number; height: number },
): LandmarkMesh | undefined {
  const { scene, frame, depth } = reference;
  if (scene.topology !== 'square' || !(depth > 0) || !Number.isFinite(depth) ||
      !Number.isSafeInteger(image.width) || image.width < 1 ||
      !Number.isSafeInteger(image.height) || image.height < 1) return undefined;

  const tops = scene.faces.filter(face => face.kind === 'top');
  if (tops.length !== 1) return undefined;
  const top = rasterFacePoints(tops[0], frame);
  const sides = scene.faces.flatMap(face => {
    if (face.kind !== 'side') return [];
    const points = rasterFacePoints(face, frame); // Same fixed-view backface test as canonical coverage.
    return points ? [points] : [];
  });
  if (!top || top.length !== 4 || sides.length !== 2 || sides.some(side => side.length !== 4)) return undefined;

  const byX = [...top].sort((a, b) => a.x - b.x);
  const byY = [...top].sort((a, b) => a.y - b.y);
  const [back, right, front, left] = [byY[0], byX[3], byY[3], byX[0]];
  const bottom = sides.flat().filter(point => point.world.z === -depth);
  const below = ({ world }: typeof front) => bottom.find(point => point.world.x === world.x && point.world.y === world.y);
  const baseRight = below(right), baseFront = below(front), baseLeft = below(left);
  if (!baseRight || !baseFront || !baseLeft) return undefined;

  const landmark = (id: string, label: string, { x, y, world }: typeof front): Landmark =>
    ({ id, label, destination: { x, y }, vertex: { ...world } });
  const landmarks = [
    landmark('top-back', 'Top back', back), landmark('top-right', 'Top right', right),
    landmark('top-front', 'Top front', front), landmark('top-left', 'Top left', left),
    landmark('base-right', 'Base right', baseRight), landmark('base-front', 'Base front', baseFront),
    landmark('base-left', 'Base left', baseLeft),
  ];
  const indices = new Map(landmarks.map(({ vertex }, i) => [vertexKey(vertex), i]));
  if (indices.size !== landmarks.length) return undefined;
  const triangles: Triangle[] = [];
  for (const face of [top, ...sides]) {
    const ring = face.map(({ world }) => indices.get(vertexKey(world)) ?? -1);
    const start = ring.indexOf(2); // Top front belongs to all three faces; fan out from this shared corner.
    if (start < 0 || ring.includes(-1)) return undefined;
    triangles.push([2, ring[(start + 1) % 4], ring[(start + 2) % 4]],
      [2, ring[(start + 2) % 4], ring[(start + 3) % 4]]);
  }

  const { sourceScale, left: insetX, top: insetY } = artworkFit(frame, image);
  // Inverse of neutral aspect fit, not live registration. These intentionally may lie outside the image.
  const initial = landmarks.map(({ destination: { x, y } }) =>
    ({ x: (x - insetX) / sourceScale, y: (y - insetY) / sourceScale }));
  const mesh = { landmarks, triangles, initial };
  return isValidLandmarkMapping(mesh, initial) ? mesh : undefined;
}

function orientation(a: Point, b: Point, c: Point): number {
  const left = (b.x - a.x) * (c.y - a.y), right = (b.y - a.y) * (c.x - a.x);
  const delta = left - right;
  return Math.abs(delta) <= 16 * Number.EPSILON * (Math.abs(left) + Math.abs(right)) ? 0 : Math.sign(delta);
}

const between = (a: number, b: number, c: number) => Math.min(a, b) <= c && c <= Math.max(a, b);
const onSegment = (a: Point, b: Point, c: Point) => between(a.x, b.x, c.x) && between(a.y, b.y, c.y);

function intersects(a: Point, b: Point, c: Point, d: Point): boolean {
  const p = orientation(a, b, c), q = orientation(a, b, d);
  const r = orientation(c, d, a), s = orientation(c, d, b);
  return (p * q < 0 && r * s < 0) ||
    (p === 0 && onSegment(a, b, c)) || (q === 0 && onSegment(a, b, d)) ||
    (r === 0 && onSegment(c, d, a)) || (s === 0 && onSegment(c, d, b));
}

/** Validate original-pixel coordinates without clamping to the image or changing the last accepted edit. */
export function isValidLandmarkMapping(mesh: LandmarkMesh, points: readonly Point[]): boolean {
  if (points.length !== mesh.landmarks.length || points.length !== mesh.initial.length) return false;
  // Permit off-image edits, including very wide/tall fits, but reject runaway pointer coordinates.
  const limit = 8 * Math.max(1, ...mesh.initial.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]));
  if (!Number.isFinite(limit)) return false;
  for (const point of points) {
    if (!point || !(Math.abs(point.x) <= limit && Math.abs(point.y) <= limit)) return false;
  }
  const edges = new Map<string, { a: number; b: number; count: number }>();
  for (const [a, b, c] of mesh.triangles) {
    const initialArea = area(mesh.initial[a], mesh.initial[b], mesh.initial[c]);
    const nextArea = area(points[a], points[b], points[c]);
    if (orientation(points[a], points[b], points[c]) !== Math.sign(initialArea) ||
        !(Math.abs(nextArea) > Math.abs(initialArea) * 1e-8)) return false;
    for (const [start, end] of [[a, b], [b, c], [c, a]]) {
      const key = `${Math.min(start, end)},${Math.max(start, end)}`;
      const edge = edges.get(key);
      if (edge) edge.count++;
      else edges.set(key, { a: start, b: end, count: 1 });
    }
  }

  // For a triangulated disk, consistent nonzero winding and a simple boundary preclude interior overlaps.
  const rim = [...edges.values()].filter(edge => edge.count === 1);
  for (let i = 0; i < rim.length; i++) {
    const { a, b } = rim[i];
    for (let j = i + 1; j < rim.length; j++) {
      const { a: c, b: d } = rim[j];
      const shared = a === c || a === d ? a : b === c || b === d ? b : undefined;
      if (shared === undefined) {
        if (intersects(points[a], points[b], points[c], points[d])) return false;
      } else {
        const origin = points[shared], p = points[a === shared ? b : a], q = points[c === shared ? d : c];
        if (orientation(origin, p, q) === 0 && (onSegment(origin, p, q) || onSegment(origin, q, p))) return false;
      }
    }
  }
  return true;
}

/** Compile a snapshot from canonical frame pixels to continuous original pixels (the sampler floors them). */
export function landmarkMapping(mesh: LandmarkMesh, points: readonly Point[]): (x: number, y: number) => Point | undefined {
  if (!isValidLandmarkMapping(mesh, points)) return () => undefined;
  const xs = mesh.landmarks.map(({ destination }) => destination.x);
  const ys = mesh.landmarks.map(({ destination }) => destination.y);
  const left = Math.min(...xs) - EDGE_TOLERANCE, right = Math.max(...xs) + EDGE_TOLERANCE;
  const top = Math.min(...ys) - EDGE_TOLERANCE, bottom = Math.max(...ys) + EDGE_TOLERANCE;
  const triangles = mesh.triangles.map(([i, j, k]) => {
    const a = mesh.landmarks[i].destination, b = mesh.landmarks[j].destination, c = mesh.landmarks[k].destination;
    const [p, q, r] = [points[i], points[j], points[k]];
    const determinant = area(a, b, c);
    const sign = Math.sign(determinant);
    return {
      a, b, c, determinant, sign,
      ab: distance(a, b) * EDGE_TOLERANCE, bc: distance(b, c) * EDGE_TOLERANCE, ca: distance(c, a) * EDGE_TOLERANCE,
      sx: p.x, sy: p.y, qx: q.x - p.x, qy: q.y - p.y, rx: r.x - p.x, ry: r.y - p.y,
    };
  });
  return (x, y) => {
    if (!(x >= left && x <= right && y >= top && y <= bottom)) return undefined;
    for (const triangle of triangles) {
      const { a, b, c, determinant, sign, ab, bc, ca, sx, sy, qx, qy, rx, ry } = triangle;
      const wc = cross(a, b, x, y);
      if (wc * sign < -ab || cross(b, c, x, y) * sign < -bc) continue;
      const wb = cross(c, a, x, y);
      if (wb * sign < -ca) continue;
      const u = wb / determinant, v = wc / determinant;
      return { x: sx + u * qx + v * rx, y: sy + u * qy + v * ry };
    }
    return undefined;
  };
}
