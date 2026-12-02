import { describe, expect, it } from 'vitest';
import { makeReferenceGeometry, parseReferenceGeometry, landmarkCorrespondence, processArtwork } from '../src/geometry-lab/artwork-registration';
import { buildElevatedArrangement } from '../src/geometry-lab/geometry';
import { createLandmarkMesh } from '../src/geometry-lab/landmarks';
import { createArtworkProjection, defaultRegistration, isolatedProjectionReference } from '../src/geometry-lab/projection';

const spec = makeReferenceGeometry('square', .5);
const stamp = isolatedProjectionReference(spec.topology, spec.referenceExtrusion);
const image = { width: 160, height: 128, rgba: new Uint8ClampedArray(160 * 128 * 4).fill(255) };
const mesh = createLandmarkMesh(stamp, image)!;
const estimates = landmarkCorrespondence(mesh, image, mesh.initial);

describe('portable artwork registration', () => {
  it('round-trips the same canonical half-unit reference and rejects conflicting geometry', () => {
    expect(parseReferenceGeometry(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    expect(spec.frame.height).toBe(782);
    expect(spec.worldDimensions).toEqual({ width: 2.5, depth: 2.5 });
    expect(new Set(spec.vertices.map(({ z }) => z))).toEqual(new Set([0, -.5]));
    expect(spec.landmarks).toHaveLength(7);
    expect(() => parseReferenceGeometry({ ...spec, referenceExtrusion: .25 })).toThrow(/canonical/);
    expect(() => parseReferenceGeometry({ ...spec, camera: { ...spec.camera, yaw: 90 } })).toThrow(/canonical/);
  });

  it('regenerates one continuous warp from pixel coordinates and reports quality independently', () => {
    const original = image.rgba.slice();
    const { metadata, mapping } = processArtwork(image, spec, { estimates });
    expect(metadata.validation.valid).toBe(true);
    expect(metadata.validation.sharedFaceContinuity).toBe(true);
    expect(metadata.validation.metrics?.uncoveredRegion).toBeCloseTo(0);
    expect(metadata.validation.metrics?.triangles).toHaveLength(6);
    for (const [i, { destination }] of mesh.landmarks.entries()) {
      expect(mapping?.(destination.x, destination.y)?.x).toBeCloseTo(mesh.initial[i].x);
      expect(mapping?.(destination.x, destination.y)?.y).toBeCloseTo(mesh.initial[i].y);
    }
    expect(processArtwork(image, spec, { estimates: metadata }).metadata.landmarks).toEqual(metadata.landmarks);
    expect(() => processArtwork(image, makeReferenceGeometry('square', .25), { estimates: metadata })).toThrow(/different reference/);
    const transparent = processArtwork({ ...image, rgba: new Uint8ClampedArray(image.rgba.length) }, spec, { estimates });
    expect(transparent.metadata.validation).toMatchObject({
      valid: true, requiresReview: true, metrics: { uncoveredRegion: 1 },
    });
    const inconclusive = processArtwork({ ...image, rgba: new Uint8ClampedArray(image.rgba.length) }, spec, { estimates, refine: true });
    expect(inconclusive.metadata.detection.refinement).toBe('retained-estimates');
    expect(inconclusive.metadata.landmarks).toEqual(estimates.landmarks);
    expect(inconclusive.metadata.validation.requiresReview).toBe(true);
    expect(image.rgba).toEqual(original);
  });

  it('rejects invalid drawings, unknown identities and unsupported geometry', () => {
    const inverted = { ...estimates, landmarks: { ...estimates.landmarks, 'top-back': estimates.landmarks['top-front'] } };
    expect(processArtwork(image, spec, { estimates: inverted })).toMatchObject({
      mapping: undefined, metadata: { validation: { valid: false, requiresReview: true } },
    });
    const badId = { ...estimates, landmarks: { ...estimates.landmarks, 'top-back': undefined } };
    expect(() => processArtwork(image, spec, { estimates: badId })).toThrow(/top-back/);
    expect(processArtwork(image, makeReferenceGeometry('hex', .5)).metadata.validation.valid).toBe(false);
  });

  it('clips shallow walls, covers the reference depth, and exposes clay below the reference without stretching', () => {
    const { mapping } = processArtwork(image, spec, { estimates });
    const sampler = (foundation: number, level = 0) => {
      const terrain = buildElevatedArrangement('square', 'single', foundation, new Map([['0,0', level]]));
      const sample = createArtworkProjection(stamp, image, defaultRegistration, terrain, '0,0', mapping)!;
      return (localZ: number) => terrain.faces.filter(face => face.kind === 'side').flatMap(face => {
        const [a, b] = face.vertices;
        const z = level * .25 + localZ;
        if (z < terrain.foundationBottom) return [];
        return [sample.sample(face, (a.x + b.x) / 2, (a.y + b.y) / 2, z)];
      }).filter(value => value >= 0);
    };
    expect(sampler(.25)(-.20)).toHaveLength(2);
    expect(sampler(.25)(-.45)).toEqual([]);
    expect(sampler(.50)(-.45)).toHaveLength(2);
    expect(sampler(1)(-.60)).toEqual([]);
    expect(sampler(.25)(-.20)).toEqual(sampler(.50)(-.20));
    expect(sampler(1)(-.20)).toEqual(sampler(.50)(-.20));
    expect(sampler(.50, 4)(-.20)).toEqual(sampler(.50)(-.20));
    expect(spec.referenceExtrusion).toBe(.50);
  });
});
