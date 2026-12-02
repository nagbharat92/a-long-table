import { describe, expect, it } from 'vitest';
import { buildIslandLandform, generateIslandLandform } from './core/island-landform';
import { createIslandEnvironment } from './render/island-environment';
import { resetWaterSettings } from './render/island-water-settings';
import { createDefaultLayersInspection } from './render/landform-diagnostics';

describe('water settings integration', () => {
  it('applies wave and optical effect multipliers to an existing CPU frame without replacing cached fields', () => {
    const cells = new Uint8Array(64), heights = new Float32Array(64);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) {
      cells[y * 8 + x] = 1; heights[y * 8 + x] = 1;
    }
    const island = buildIslandLandform({ seed: 153028, generatorVersion: 'test', provenance: 'test-fixture',
      width: 8, height: 8, tileSize: 8, seaLevel: 0, cells, heights,
      elevations: new Uint8Array(64), rampIds: new Int32Array(64).fill(-1), ramps: [] });
    const environment = createIslandEnvironment(island);
    const depth = environment.waterDepth, mesh = environment.shoreMesh, sun = environment.sun;
    const layers = createDefaultLayersInspection();
    layers.water.waves = true;
    layers.water.surfaceHighlights = true;
    const frame = environment.render('oblique', { width: 220, height: 160, origin: { x: 110, y: 55 } },
      undefined, { layers }, { center: { x: 32, y: 32 }, yaw: 0.37 });
    frame.animate(2.4);
    const baseline = frame.raster.pixels.slice();
    const effects = ['waveSpeed', 'waveScale', 'waveStrength', 'foamStrength', 'rippleStrength',
      'reflectionStrength', 'causticStrength', 'refractionStrength', 'surfaceHighlightStrength'] as const;
    for (const field of effects) {
      environment.setWaterSettings({ ...resetWaterSettings(), [field]: field === 'waveScale' ? 4 : 0 });
      frame.animate(2.4);
      expect(frame.raster.pixels.some((value, index) => value !== baseline[index]), field).toBe(true);
      expect(environment.waterDepth).toBe(depth);
      expect(environment.shoreMesh).toBe(mesh);
      expect(environment.sun).toBe(sun);
    }
    environment.setWaterSettings(resetWaterSettings());
    frame.animate(2.4);
    expect(frame.raster.pixels).toEqual(baseline);
  });
  it('updates independent immutable settings without invalidating geometry, sun or cached depth', () => {
    const island = generateIslandLandform(153028);
    const environment = createIslandEnvironment(island);
    const depth = environment.waterDepth, shore = environment.shoreMesh, sun = environment.sun;
    const triangles = JSON.stringify([island.triangles, island.beach.underwaterTriangles]);
    const settings = resetWaterSettings();
    settings.deep = [30, 95, 110];
    environment.setWaterSettings(settings);
    settings.deep = [250, 0, 0];
    expect(environment.waterSettings.deep).toEqual([30, 95, 110]);
    expect(Object.isFrozen(environment.waterSettings)).toBe(true);
    expect(Object.isFrozen(environment.waterSettings.deep)).toBe(true);
    expect(environment.waterDepth).toBe(depth);
    expect(environment.shoreMesh).toBe(shore);
    expect(environment.sun).toBe(sun);
    expect(JSON.stringify([island.triangles, island.beach.underwaterTriangles])).toBe(triangles);
    const previous = environment.waterSettings;
    expect(() => environment.setWaterSettings({ ...settings, noiseSpeed: NaN })).toThrow('Water noiseSpeed');
    expect(environment.waterSettings).toBe(previous);
  });
});
