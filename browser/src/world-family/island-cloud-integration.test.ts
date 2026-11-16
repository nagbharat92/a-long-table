import { describe, expect, it } from 'vitest';
import type { World } from './core/contracts';
import { buildIslandLandform } from './core/island-landform';
import { createIslandEnvironment } from './render/island-environment';
import { createDefaultLayersInspection } from './render/landform-diagnostics';
import { createIslandSun, DEFAULT_SUN } from './render/island-sun';

function fixture() {
  const world: World = {
    seed: 77, generatorVersion: 'cloud-fixture', provenance: 'test-fixture',
    width: 32, height: 32, tileSize: 4, seaLevel: 0,
    cells: new Uint8Array(1024).fill(1), heights: new Float32Array(1024).fill(1),
    elevations: new Uint8Array(1024), rampIds: new Int32Array(1024).fill(-1), ramps: [],
  };
  return buildIslandLandform(world);
}
const viewport = { width: 180, height: 180, origin: { x: 20, y: 30 } };

describe('cloud lighting integration', () => {
  it('reflects clouds only in water, reversibly, without changing land pixels or geometry', () => {
    const island = fixture(), before = structuredClone(island);
    const environment = createIslandEnvironment(island, { ...DEFAULT_SUN, mapSize: 512 }, undefined, { clouds: true });
    const view = { width: 400, height: 300, origin: { x: 170, y: 100 } };
    const frame = environment.render('oblique', view);
    const initial = frame.raster.pixels.slice(), depth = frame.raster.depth.slice();
    environment.setCloudReflections(true);
    frame.animate(0);
    let changed = 0;
    for (let i = 0; i < frame.waterMask.length; i++) {
      const offset = i * 4;
      const different = initial.subarray(offset, offset + 3).some((value, c) => value !== frame.raster.pixels[offset + c]);
      if (different) {
        expect(frame.waterMask[i] || frame.shoreWaveMask[i]).toBeTruthy();
        changed++;
      }
    }
    expect(changed).toBeGreaterThan(50);
    environment.setCloudReflections(false);
    frame.animate(0);
    expect(frame.raster.pixels).toEqual(initial);
    expect(frame.raster.depth).toEqual(depth);
    expect(island).toEqual(before);
  });

  it('attenuates only direct sunlight, including when terrain shadow strength is zero', () => {
    const color = [140, 180, 90], up = { x: 0, y: 0, z: 1 };
    const sun = createIslandSun([], { ...DEFAULT_SUN, shadowStrength: 0 });
    const ambient = createIslandSun([], { ...DEFAULT_SUN, intensity: 0 });
    expect(sun.shade(color, up, 1, 1, 0)).toEqual(ambient.shade(color, up));
    const shade = sun.shade(color, up, 1, 1, 0.6);
    const clear = sun.shade(color, up);
    expect(shade.every((value, i) => value < clear[i] && value > ambient.shade(color, up)[i])).toBe(true);
    expect(ambient.shade(color, up, 1, 1, 0.6)).toEqual(ambient.shade(color, up));
    const shadowed = createIslandSun([], { ...DEFAULT_SUN, shadowStrength: 1 });
    expect(shadowed.shade(color, up, 0, 1, 0.6)).toEqual(shadowed.shade(color, up, 0));
    expect(() => sun.shade(color, up, 1, 1, NaN)).toThrow('Cloud transmission');
  });

  it.each(['current', 'oblique'] as const)('animates %s terrain without accumulating darkness or changing geometry', projection => {
    const island = fixture(), before = structuredClone(island);
    const environment = createIslandEnvironment(island, { ...DEFAULT_SUN, mapSize: 512 }, undefined, { clouds: true });
    const layers = createDefaultLayersInspection();
    layers.water.visible = false;
    const frame = environment.render(projection, viewport, undefined, { layers });
    const initial = frame.raster.pixels.slice(), depth = frame.raster.depth.slice();
    environment.setCloudTime(30);
    frame.animate(0);
    let changed = 0;
    for (let i = 0; i < initial.length; i++) changed += Number(initial[i] !== frame.raster.pixels[i]);
    expect(changed).toBeGreaterThan(30);
    const later = frame.raster.pixels.slice();
    frame.animate(0);
    expect(frame.raster.pixels).toEqual(later);
    environment.setCloudTime(0);
    frame.animate(0);
    expect(frame.raster.pixels).toEqual(initial);
    expect(frame.raster.depth).toEqual(depth);
    expect(island).toEqual(before);
  });

  it('keeps the original image exactly when disabled and preserves the elevation plan', () => {
    const island = fixture();
    const environment = createIslandEnvironment(island, { ...DEFAULT_SUN, mapSize: 512 });
    const baseline = environment.render('current', viewport).raster.pixels.slice();
    environment.setCloudTime(30);
    expect(environment.render('current', viewport).raster.pixels).toEqual(baseline);
    const plan = environment.render('plan', viewport).raster.pixels.slice();
    environment.setClouds(true);
    expect(environment.render('plan', viewport).raster.pixels).toEqual(plan);
    expect(() => environment.setCloudTime(Infinity)).toThrow('finite');
  });
});
