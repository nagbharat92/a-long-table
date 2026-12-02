import { describe, expect, it } from 'vitest';
import { ring, type Point, type Topology } from '../src/geometry-lab/geometry';
import { createLandmarkRegistration } from '../src/geometry-lab/landmark-registration';
import { createLandmarkMesh } from '../src/geometry-lab/landmarks';
import { defaultRegistration, isolatedProjectionReference, type ProjectionReference, type Registration } from '../src/geometry-lab/projection';
import { framePoint } from '../src/geometry-lab/reference';

const image = { width: 720, height: 380 };
const registration = { x: .12, y: -.08, scale: 1.17 };
const edgeKey = ([a, b]: readonly [number, number]) => `${Math.min(a, b)}-${Math.max(a, b)}`;
const withFaces = (reference: ProjectionReference, faces: ProjectionReference['scene']['faces']): ProjectionReference =>
  ({ ...reference, scene: { ...reference.scene, faces } });

function expectFit(point: Point, destination: Point, { frame }: ProjectionReference, fit: Registration) {
  const scale = Math.min(frame.width / image.width, frame.height / image.height) * fit.scale;
  expect((point.x - image.width / 2) * scale + frame.width * (.5 + fit.x)).toBeCloseTo(destination.x, 9);
  expect((point.y - image.height / 2) * scale + frame.height * (.5 + fit.y)).toBeCloseTo(destination.y, 9);
}

describe('manual landmark registration', () => {
  it.each([
    { topology: 'square', baseCorners: [1, 2, 3], baseSegments: [[1, 2], [2, 3]] },
    { topology: 'hex', baseCorners: [0, 1, 2, 5], baseSegments: [[0, 1], [1, 2], [5, 0]] },
  ] as const)('uses the top ring and only actual visible walls on a $topology', ({ topology, baseCorners, baseSegments }) => {
    const reference = isolatedProjectionReference(topology, .5);
    const model = createLandmarkRegistration(reference, image, registration);
    const corners = ring(topology, { i: 0, j: 0 });
    const count = corners.length;
    expect(model.targets.map(({ kind, vertex, label }) => ({ kind, vertex, label }))).toEqual([
      ...corners.map((p, i) => ({ kind: 'top', vertex: { ...p, z: 0 }, label: `Top corner ${i + 1}` })),
      ...baseCorners.map((i, j) => ({ kind: 'base', vertex: { ...corners[i], z: -.5 }, label: `Bottom corner ${j + 1}` })),
    ]);
    expect(new Set(model.targets.map(({ id }) => id)).size).toBe(model.targets.length);
    const baseIndex = (i: number) => count + (baseCorners as readonly number[]).indexOf(i);
    const expectedEdges: [number, number][] = [
      ...corners.map((_, i): [number, number] => [i, (i + 1) % count]),
      ...baseSegments.map(([a, b]): [number, number] => [baseIndex(a), baseIndex(b)]),
      ...baseCorners.map((i): [number, number] => [i, baseIndex(i)]),
    ];
    expect(model.edges.map(edgeKey).sort()).toEqual(expectedEdges.map(edgeKey).sort());
    for (const [i, { vertex, destination }] of model.targets.entries()) {
      const { x, y } = framePoint(vertex, reference.frame);
      expect(destination).toEqual({ x, y });
      expectFit(model.initial[i], destination, reference, registration);
    }
    expect(model.structural).toEqual(model.initial);
    expect(model.material).toEqual([]);
    expect(model.nextMaterialId).toBe(1);
    expect(createLandmarkRegistration(withFaces(reference, [...reference.scene.faces].reverse()), image, registration))
      .toEqual(model);
  });

  it('snapshots square correction points by exact world vertex, not mesh order, landmark ID, or projected position', () => {
    const reference = isolatedProjectionReference('square', .5);
    const mesh = createLandmarkMesh(reference, image)!;
    const order = [5, 0, 3, 4, 1, 6, 2];
    const reordered = { ...mesh, landmarks: order.map(i => ({ ...mesh.landmarks[i], id: `other-${i}` })) };
    const points = order.map(i => ({ x: i * 6.25 - 11.5, y: i * 26.75 }));
    const seed = { mesh: reordered, points };
    const model = createLandmarkRegistration(reference, image, registration, seed);
    expect(model.initial).toEqual(order.map((_, i) => points[order.indexOf(i)]));
    expect(model.structural).toEqual(model.initial);
    expect(model.structural[0]).not.toBe(model.initial[0]);
    points[1].x = 900;
    expect(model.initial[0]).toEqual({ x: -11.5, y: 0 });
    expect(model.structural[0]).toEqual({ x: -11.5, y: 0 });

    const deeper = isolatedProjectionReference('square', 1);
    const rematched = createLandmarkRegistration(deeper, image, registration, seed);
    expect(rematched.targets.map(({ id }) => id)).toEqual(model.targets.map(({ id }) => id));
    for (const [i, { kind, destination }] of rematched.targets.entries()) {
      if (kind === 'top') expect(rematched.structural[i]).toEqual(points[order.indexOf(i)]);
      else expectFit(rematched.structural[i], destination, deeper, registration);
    }
  });

  it.each<Topology>(['square', 'hex'])('keeps only the top outline when %s is flat or lacks visible side faces', topology => {
    const flat = isolatedProjectionReference(topology, 0);
    const raised = isolatedProjectionReference(topology, .5);
    const topOnly = withFaces(raised, raised.scene.faces.filter(face => face.kind === 'top'));
    for (const reference of [flat, topOnly]) {
      const { targets, edges } = createLandmarkRegistration(reference, image, defaultRegistration);
      const count = ring(topology, { i: 0, j: 0 }).length;
      expect(targets).toHaveLength(count);
      expect(targets.every(({ kind, vertex }) => kind === 'top' && vertex.z === 0)).toBe(true);
      expect(edges).toEqual(targets.map((_, i) => [i, (i + 1) % count]));
    }
  });

  it('does not bridge an absent hex wall just because both of its bottom corners are visible', () => {
    const reference = isolatedProjectionReference('hex', .5);
    const middleWall = reference.scene.faces.find(face => face.kind === 'side')!;
    const remaining = withFaces(reference, reference.scene.faces.filter(face => face !== middleWall));
    const model = createLandmarkRegistration(reference, image, registration);
    const gap = createLandmarkRegistration(remaining, image, registration);
    expect(gap.targets).toEqual(model.targets);
    const [a, b] = middleWall.vertices.slice(0, 2).map(vertex => model.targets.findIndex(target =>
      target.vertex.x === vertex.x && target.vertex.y === vertex.y && target.vertex.z === vertex.z));
    expect(gap.edges.map(edgeKey)).toEqual(model.edges.map(edgeKey).filter(key => key !== edgeKey([a, b])));
    expect(gap.edges).toHaveLength(model.edges.length - 1);
  });
});
