import { describe, expect, it, vi } from 'vitest';
import type { World } from './core/contracts';
import type { LandTriangle, LandVertex } from './core/landform-study';
import { createIslandSurface } from './render/island-surface';
import { createDefaultLayersInspection } from './render/landform-diagnostics';
import { createIslandSun, DEFAULT_SUN, type IslandSun } from './render/island-sun';

const wall: LandTriangle = {
  vertices: [{ x: 0, y: 0, z: 16 }, { x: 0, y: 0, z: 0 }, { x: 64, y: 0, z: 0 }],
  plane: 'middle', level: 1, layer: 'uplands', wallTop: 16, wallBottom: 0,
};
const points: LandVertex[] = Array.from({ length: 60 }, (_, i) => ({
  x: i + 0.5, y: 0, z: 3 + (i % 9),
}));
function fixture(): World {
  return {
    seed: 902479, generatorVersion: 'cliff-fixture', provenance: 'test-fixture',
    width: 16, height: 16, tileSize: 4, seaLevel: 0,
    heights: new Float32Array(256).fill(0.35), cells: new Uint8Array(256).fill(1),
    elevations: new Uint8Array(256).fill(1), rampIds: new Int32Array(256).fill(-1), ramps: [],
  };
}
function surfaces() {
  const world = fixture(), before = structuredClone(world);
  const sun = createIslandSun([wall]);
  const sunlight = () => sun;
  const original = createIslandSurface(world, undefined, [], undefined, undefined, sunlight);
  const procedural = createIslandSurface(world, undefined, [], undefined, undefined, sunlight,
    undefined, undefined, true, false, { cliffMaterial: true });
  return { world, before, original, procedural };
}

describe('isolated upland cliff material integration', () => {
  it('changes textured upland walls without changing the source world or region diagnostic', () => {
    const { world, before, original, procedural } = surfaces();
    const inspection = { ...createDefaultLayersInspection().uplands, lighting: false };
    let changed = 0;
    for (const point of points) {
      if (procedural.shadeLayer(wall, point, inspection).join() !== original.shadeLayer(wall, point, inspection).join()) changed++;
      expect(procedural.regions(wall, point)).toEqual(original.regions(wall, point));
    }
    expect(changed).toBeGreaterThan(points.length * 0.9);
    expect(world).toEqual(before);
  });

  it('leaves tops, gully floors, coastal base walls and submerged rock unchanged', () => {
    const { original, procedural } = surfaces();
    const top: LandTriangle = {
      ...wall, plane: 'top',
      vertices: [{ x: 0, y: 0, z: 16 }, { x: 64, y: 0, z: 16 }, { x: 0, y: 64, z: 16 }],
    };
    const untouched = [
      top, { ...top, ascentId: 0 },
      { ...wall, level: 0, layer: 'base' as const },
      { ...wall, submerged: true, layer: 'seabed' as const },
    ];
    for (const triangle of untouched) {
      for (const sample of points.slice(0, 6)) {
        const point = triangle.plane === 'top' ? { ...sample, z: 16 } : sample;
        expect(procedural.shade(triangle, point)).toEqual(original.shade(triangle, point));
        expect(procedural.shadeLayer(triangle, point)).toEqual(original.shadeLayer(triangle, point));
      }
    }
  });

  it('removes material relief when textures are off and preserves geometric normals and checker diagnostics', () => {
    const { original, procedural } = surfaces();
    const inspection = createDefaultLayersInspection().uplands;
    for (const point of points.slice(0, 12)) {
      for (const flags of [{ textures: false }, { normals: true }, { uvChecker: true }]) {
        expect(procedural.shadeLayer(wall, point, { ...inspection, ...flags }))
          .toEqual(original.shadeLayer(wall, point, { ...inspection, ...flags }));
      }
    }
  });

  it('uses the same field across triangle subdivisions and both surface shading entry points', () => {
    const { procedural } = surfaces();
    const split: LandTriangle = {
      ...wall,
      vertices: [wall.vertices[0], { x: 32, y: 0, z: 0 }, wall.vertices[2]],
    };
    for (const point of points) {
      expect(procedural.shade(split, point)).toEqual(procedural.shade(wall, point));
      expect(procedural.shadeLayer(wall, point)).toEqual(procedural.shade(wall, point));
      expect(procedural.shadeLayer(wall, point, undefined, undefined, 1, 0))
        .toEqual(procedural.shade(wall, point, 0));
    }
  });

  it('uses material normals for lighting but geometric normals for shadow visibility', () => {
    const visibility = vi.fn((_point: LandVertex, _normal?: { x: number; y: number; z: number }) => 1);
    const shade = vi.fn<IslandSun['shade']>((color, _normal) =>
      [color[0], color[1], color[2]]);
    const sun: IslandSun = { settings: DEFAULT_SUN, direction: { x: 1, y: 0, z: 0 }, visibility, shade };
    const surface = createIslandSurface(fixture(), undefined, [], undefined, undefined, () => sun,
      undefined, undefined, true, false, { cliffMaterial: true });
    for (const point of points) {
      surface.shade(wall, point);
      surface.shadeLayer(wall, point);
    }
    expect(visibility.mock.calls).toHaveLength(points.length * 2);
    for (const [, normal] of visibility.mock.calls) {
      expect(normal).toMatchObject({ x: 0, y: -1, z: 0 });
    }
    expect(shade.mock.calls.some(([, normal]) => Math.abs(normal.x) + Math.abs(normal.z) > 0.01)).toBe(true);
    expect(shade.mock.calls.some(([, , , skyFill]) => skyFill !== undefined && skyFill < 1)).toBe(true);
  });
});
