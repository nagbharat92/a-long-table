import { describe, expect, it } from 'vitest';
import { makeReferenceGeometry } from '../src/geometry-lab/artwork-registration';
import { artworkProjection, bindArtwork, detectArtwork, meshAvailability, newArtworkStudy, prepareArtwork, validatePreparedArtwork } from '../src/geometry-lab/artwork-study';
import { defaultRegistration, isolatedProjectionReference } from '../src/geometry-lab/projection';
import { rasterize } from '../src/geometry-lab/reference';

const square = makeReferenceGeometry('square', .5);

function fixture(topology: 'square' | 'hex' = 'square') {
  const { scene, frame } = isolatedProjectionReference(topology, .5);
  const { width, height, rgba: pixels } = rasterize(scene, frame);
  const rgba = new Uint8ClampedArray(pixels);
  const study = newArtworkStudy();
  study.image = { width, height, data: rgba, colorSpace: 'srgb' };
  return { study, rgba };
}

describe('Geometry Lab automatic artwork preparation', () => {
  it('initializes a full-strength mesh, seeded from untouched artwork, at neutral fit with edge padding', () => {
    const { study, rgba } = fixture();
    const original = rgba.slice();
    study.values = { x: .3, y: .2, scale: 2 };
    study.coverage = { enabled: false, distance: 0, showFilled: true };
    prepareArtwork(study, square);

    expect(study.binding?.spec).toBe(square);
    expect(study.values).toEqual(defaultRegistration);
    expect(study.coverage).toEqual({ enabled: true, distance: 12, showFilled: false });
    expect(study.preparation).toEqual({ status: 'ready' });
    expect(study.quality?.validation).toMatchObject({ valid: true, requiresReview: false });
    expect(study.deformation).toEqual({ method: 'mesh', strength: 1 });
    expect(study.style).toBe('corrected');
    expect(meshAvailability(study)).toBeUndefined();
    const correction = study.correction!;
    const record = study.landmarkRegistration!;
    for (const [i, { vertex }] of correction.mesh.landmarks.entries()) {
      const target = record.targets.findIndex(t => t.vertex.x === vertex.x && t.vertex.y === vertex.y && t.vertex.z === vertex.z);
      expect(record.structural[target]).toEqual(correction.points[i]);
    }
    const view = { canonicalView: true, extrusion: .5, wire: true, constraints: true };
    const projection = artworkProjection(study, study.binding!.reference.scene, '0,0', study.style, view);
    expect(projection?.meshOverlay?.pins).toHaveLength(7);
    expect(projection?.samplePadding).toBeTypeOf('function');
    expect(Buffer.from(rgba.buffer).equals(Buffer.from(original.buffer))).toBe(true);
  });

  it('keeps a valid but warned-about candidate inactive', () => {
    const { study, rgba } = fixture();
    // Remove visible top artwork without touching the silhouette or the front material transition.
    for (let y = 240; y < 420; y++) {
      rgba.fill(0, (y * study.image!.width + 360) * 4, (y * study.image!.width + 660) * 4);
    }
    prepareArtwork(study, square);

    expect(study.quality?.validation).toMatchObject({ valid: true, requiresReview: true });
    expect(study.preparation).toEqual({ status: 'review', detail: 'Review uncovered or translucent artwork coverage.' });
    expect(study.landmarkRegistration?.structural).toHaveLength(7);
    expect(meshAvailability(study)).toBeUndefined();
    expect(study.deformation.method).toBe('existing');
    expect(study.style).toBe('registered');
    expect(validatePreparedArtwork(study)).toEqual(study.preparation);
    expect(study.deformation.method).toBe('existing');
  });

  it('leaves a failed square detection at uniform fit and clears the old preparation when rebound', () => {
    const { study, rgba } = fixture();
    prepareArtwork(study, square);
    rgba.fill(0);
    prepareArtwork(study, square);

    expect(study.quality?.validation.valid).toBe(false);
    expect(study.preparation).toEqual({ status: 'review', detail: study.quality?.validation.warnings[0] });
    expect(study.landmarkRegistration).toBeUndefined();
    expect(study.correction?.points).toBe(study.correction?.mesh.initial);
    expect(study.deformation.method).toBe('existing');
    expect(study.style).toBe('registered');
    bindArtwork(study, square);
    expect(study.preparation).toBeUndefined();
  });

  it('accepts aligned hex artwork as Registered without automatic deformation and rejects missing coverage', () => {
    const { study, rgba } = fixture('hex');
    prepareArtwork(study, makeReferenceGeometry('hex', .5));

    expect(study.preparation).toEqual({ status: 'ready' });
    expect(study.deformation.method).toBe('existing');
    expect(study.style).toBe('registered');
    expect(study.landmarkRegistration?.targets.filter(t => t.kind === 'top')).toHaveLength(6);
    rgba.fill(0);
    expect(validatePreparedArtwork(study)).toMatchObject({ status: 'review', detail: expect.stringMatching(/does not cover/) });
  });

  it('revalidates edited landmarks without replacing coarse quality or changing the comparison view', () => {
    const { study } = fixture();
    prepareArtwork(study, square);
    const { quality, correction, landmarkRegistration: record } = study;
    const original = record!.structural;
    study.style = 'registered';
    study.deformation = { method: 'existing', strength: .42 };
    record!.structural = original.map(() => original[0]);

    expect(validatePreparedArtwork(study)).toMatchObject({ status: 'review', detail: expect.stringMatching(/invalid landmark/i) });
    record!.structural = original.map(({ x, y }) => ({ x: x + .1, y }));
    expect(validatePreparedArtwork(study)).toEqual({ status: 'ready' });
    expect(study.preparation).toEqual({ status: 'ready' });
    expect(study.quality).toBe(quality);
    expect(study.correction).toBe(correction);
    expect(study.style).toBe('registered');
    expect(study.deformation).toEqual({ method: 'existing', strength: .42 });
  });

  it('updates the live structural front on re-detection without discarding a manual override', () => {
    const { study } = fixture();
    prepareArtwork(study, square);
    const record = study.landmarkRegistration!;
    const front = study.correction!.mesh.landmarks.find(({ id }) => id === 'top-front')!;
    const index = record.targets.findIndex(({ vertex }) =>
      vertex.x === front.vertex.x && vertex.y === front.vertex.y && vertex.z === front.vertex.z);
    const expected = record.structural[index];
    const points = record.structural.map((p, i) => i === index ? { x: p.x, y: p.y + 3 } : p);
    const material = [{ id: 'transition-1', point: { x: 510, y: 644 } }];
    study.landmarkRegistration = { ...record, initial: points, structural: points, material };
    detectArtwork(study);
    expect(study.landmarkRegistration?.structural[index]).toEqual(expected);
    expect(study.landmarkRegistration?.material).toEqual(material);
    expect(study.deformation).toEqual({ method: 'mesh', strength: 1 });
    const manual = { ...study.landmarkRegistration!, structural: points };
    study.landmarkRegistration = manual;
    detectArtwork(study);
    expect(study.landmarkRegistration).toBe(manual);
  });
});
