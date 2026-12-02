import { describe, expect, it } from 'vitest';
import { WATER_STUDY_SEED, waterStudyParameters } from '../src/water-study/settings';
import { createDefaultLayersInspection, layersFromParameters, serializeLayersParameter } from '../src/world-family/render/landform-diagnostics';
import { waterSettingsFromParameters } from '../src/world-family/render/island-water-settings';
import { generateIslandLandform } from '../src/world-family/core/island-landform';
import { waterTransitionSettingsFromParameters } from '../src/world-family/render/island-water-transition-settings';

describe('isolated water study', () => {
  it('builds a genuinely flat island with beaches and submerged shelves, not hidden uplands', () => {
    const island = generateIslandLandform(WATER_STUDY_SEED, { uplands: false });
    expect(island.world.elevationHeights).toEqual([0]);
    expect(island.world.elevations!.every(level => level === 0)).toBe(true);
    expect(island.world.ramps).toHaveLength(0);
    expect(island.ascents).toHaveLength(0);
    expect(island.shoulders.patches).toHaveLength(0);
    expect(island.triangles.every(triangle => triangle.vertices.every(vertex => vertex.z <= 0))).toBe(true);
    expect(island.coast!.regions.length).toBeGreaterThan(1);
    expect(island.beach.underwaterTriangles.length).toBeGreaterThan(0);
    expect(generateIslandLandform(WATER_STUDY_SEED).world.elevationHeights!.length).toBeGreaterThan(1);
  }, 30000);

  it('pins the island and environment without accepting path or terrain experiments', () => {
    const params = waterStudyParameters(new URLSearchParams(
      'seed=77&mainRoad=1&clouds=0&appearance=blockout&projection=plan&checker=1&sunIntensity=0',
    ));
    expect(params.get('seed')).toBe(String(WATER_STUDY_SEED));
    expect(params.get('clouds')).toBe('1');
    expect(params.get('cloudReflections')).toBe('1');
    for (const key of ['mainRoad', 'appearance', 'projection', 'checker', 'sunIntensity']) {
      expect(params.has(key)).toBe(false);
    }
  });

  it('retains water settings and camera state, but restores all land layers', () => {
    const layers = createDefaultLayersInspection();
    layers.base.visible = false;
    layers.uplands.wireframe = true;
    layers.water.shoreFoam = false;
    const source = new URLSearchParams('water=still&cloudMotion=still&view=2&waterNoiseSpeed=0.4&cloudReflections=0&shelfWarpStrength=25&shelfChannelScale=35');
    source.set('layers', serializeLayersParameter(layers)!);
    const params = waterStudyParameters(source);
    const restored = layersFromParameters(params);
    expect(restored.base).toEqual(createDefaultLayersInspection().base);
    expect(restored.uplands).toEqual(createDefaultLayersInspection().uplands);
    expect(restored.water.shoreFoam).toBe(false);
    expect(waterSettingsFromParameters(params).noiseSpeed).toBe(0.4);
    expect(waterTransitionSettingsFromParameters(params)).toMatchObject({ warpStrength: 25, channelScale: 35 });
    for (const key of ['view', 'water', 'cloudMotion', 'cloudReflections']) expect(params.get(key)).toBe(source.get(key));
    expect(waterStudyParameters(params).toString()).toBe(params.toString());
  });

  it('rejects invalid and ambiguous water settings', () => {
    expect(() => waterStudyParameters(new URLSearchParams('waterNoiseSpeed=4'))).toThrow();
    expect(() => waterStudyParameters(new URLSearchParams('view=1&view=2'))).toThrow('Duplicate view');
    expect(() => waterStudyParameters(new URLSearchParams('cloudReflections=0&cloudReflections=1'))).toThrow();
    expect(() => waterStudyParameters(new URLSearchParams('shelfWarpStrength=500'))).toThrow();
    expect(() => waterStudyParameters(new URLSearchParams('shelfSeed=1&shelfSeed=2'))).toThrow('Duplicate');
  });
});
