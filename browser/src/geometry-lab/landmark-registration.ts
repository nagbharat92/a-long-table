import type { Point, Vertex } from './geometry';
import type { LandmarkMesh } from './landmarks';
import { artworkFit, type ProjectionReference, type Registration } from './projection';
import { framePoint, rasterFacePoints } from './reference';

export type StructuralLandmark = {
  id: string;
  label: string;
  kind: 'top' | 'base';
  vertex: Vertex;
  destination: Point;
};

export type LandmarkRegistration = {
  targets: readonly StructuralLandmark[];
  edges: readonly (readonly [number, number])[];
  initial: readonly Point[];
  structural: readonly Point[];
  material: readonly { id: string; point: Point }[];
  nextMaterialId: number;
};

const sameFootprint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

/** Snapshot an authored reference and the current source alignment for manual annotation only. */
export function createLandmarkRegistration(
  reference: ProjectionReference,
  image: { width: number; height: number },
  registration: Registration,
  seed?: { mesh: LandmarkMesh; points: readonly Point[] },
): LandmarkRegistration {
  const { scene, frame, depth } = reference;
  const top = scene.faces.find(face => face.kind === 'top')?.vertices ?? [];
  const base = new Map<number, Vertex>();
  const baseEdges = new Map<number, number>();
  if (depth > 0) {
    for (const face of scene.faces) {
      if (face.kind !== 'side') continue;
      const lower = rasterFacePoints(face, frame)?.filter(({ world }) => world.z === -depth);
      if (lower?.length !== 2) continue;
      const [a, b] = lower.map(({ world }) => top.findIndex(vertex => sameFootprint(vertex, world)));
      if (a < 0 || b < 0) continue;
      base.set(a, lower[0].world);
      base.set(b, lower[1].world);
      baseEdges.set(a, b);
    }
  }

  const landmark = (kind: StructuralLandmark['kind'], corner: number, label: string, vertex: Vertex): StructuralLandmark => {
    const { x, y } = framePoint(vertex, frame);
    return { id: `${kind}-${corner + 1}`, label, kind, vertex: { ...vertex }, destination: { x, y } };
  };
  const targets = top.map((vertex, i) => landmark('top', i, `Top corner ${i + 1}`, vertex));
  const edges: [number, number][] = top.map((_, i) => [i, (i + 1) % top.length]);
  const baseIndices = new Map<number, number>();
  // Use the canonical ring for stable IDs, even when only some walls are visible.
  for (let i = 0; i < top.length; i++) {
    const vertex = base.get(i);
    if (!vertex) continue;
    baseIndices.set(i, targets.length);
    targets.push(landmark('base', i, `Bottom corner ${baseIndices.size}`, vertex));
  }
  for (const [i, a] of baseIndices) {
    const end = baseEdges.get(i);
    const b = end === undefined ? undefined : baseIndices.get(end);
    if (b !== undefined) edges.push([a, b]);
    edges.push([i, a]);
  }

  const squareSeed = scene.topology === 'square' ? seed : undefined;
  const { sourceScale, left, top: insetY } = artworkFit(frame, image, registration);
  const initial = targets.map(({ vertex, destination }) => {
    // Match in 3D: a top and base corner share XY, but not a source correspondence.
    const match = squareSeed?.mesh.landmarks.findIndex(({ vertex: v }) => v.z === vertex.z && sameFootprint(v, vertex)) ?? -1;
    const point = squareSeed?.points[match];
    return point ? { ...point } : {
      x: (destination.x - left) / sourceScale,
      y: (destination.y - insetY) / sourceScale,
    };
  });
  return { targets, edges, initial, structural: initial.map(point => ({ ...point })), material: [], nextMaterialId: 1 };
}
