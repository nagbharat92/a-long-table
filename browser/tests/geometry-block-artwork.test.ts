import { expect, it } from 'vitest';
import { makeReferenceGeometry } from '../src/geometry-lab/artwork-registration';
import { newArtworkStudy, prepareArtwork } from '../src/geometry-lab/artwork-study';
import { buildIsolatedColumn, type Cell } from '../src/geometry-lab/geometry';
import { projectBlockArtwork } from '../src/geometry-lab/block-artwork';
import { BLOCK_BEVEL, buildModularTerrain } from '../src/geometry-lab/modular-terrain';
import { isolatedProjectionReference } from '../src/geometry-lab/projection';
import { rasterize } from '../src/geometry-lab/reference';

it('keeps roof and retained wall texels identical for all derived heights and samples the new bevel above the old base', () => {
  const reference = isolatedProjectionReference('square', 2.5);
  const stamp = rasterize(reference.scene, reference.frame);
  const study = newArtworkStudy();
  study.image = { width: stamp.width, height: stamp.height, data: new Uint8ClampedArray(stamp.rgba), colorSpace: 'srgb' };
  prepareArtwork(study, makeReferenceGeometry('square', 2.5));
  expect(study.preparation?.status).toBe('ready');
  const original = study.landmarkRegistration;
  const render = (height: number, level = 2) => {
    const cell: Cell = { address: { i: 1, j: 0 }, level, material: 'clay' };
    const origin = { x: 2.5, y: 0, z: level * .25 };
    const foundationBottom = origin.z - height;
    const scene = { topology: 'square' as const, cells: [cell], faces: buildIsolatedColumn('square', cell, foundationBottom),
      water: false, foundationBottom };
    const model = buildModularTerrain(scene, BLOCK_BEVEL, height);
    const sampler = projectBlockArtwork(study, origin, height)!;
    const top = model.scene.faces.find(face => face.kind === 'top')!;
    const wall = model.scene.faces.find(face => face.kind === 'side' && face.vertices.every(p => p.x === 3.75))!;
    const cut = model.scene.faces.find(face => face.cutInsets && face.edgeId === wall.edgeId)!;
    const midpoint = cut.vertices.reduce(({ x, y, z }, p) => ({ x: x + p.x / 4, y: y + p.y / 4, z: z + p.z / 4 }), { x: 0, y: 0, z: 0 });
    const cutSample = sampler.sample(cut, midpoint.x, midpoint.y, midpoint.z);
    expect(cutSample).toBeGreaterThanOrEqual(0);
    expect(cutSample).toBe(sampler.sample(wall, 3.75, 0, midpoint.z));
    return [sampler.sample(top, origin.x, 0, origin.z), sampler.sample(wall, 3.75, .3, origin.z - .3), cutSample];
  };
  const [roof, wall, base] = render(2.5);
  for (const height of [.5, .75, 1, 1.5, 2]) {
    const samples = render(height);
    const [top, side, cut] = samples;
    expect([top, side]).toEqual([roof, wall]);
    expect(cut).not.toBe(base);
    expect(render(height, -16)).toEqual(samples);
    expect(render(height, 24)).toEqual(samples);
  }
  expect(render(2.5)).toEqual([roof, wall, base]);
  expect(study.landmarkRegistration).toBe(original);
});
