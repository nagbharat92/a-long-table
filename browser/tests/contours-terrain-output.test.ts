import { describe, expect, it } from 'vitest';
import { sampleRidgedNoise } from '../studies/v2/contours/ridged-noise';
import { recipeNoise, terrainOutput } from '../studies/v2/contours/terrain-output';

const settings = {
  terrainRecipe: 1, noiseSeed: 77, noiseScale: 38, noiseOctaves: 3, noisePersistence: 35,
  noiseGuideMix: 0, noiseCoastFade: 20,
};

describe('Contours terrain output', () => {
  it('uses deterministic noise, changes with the noise seed, and aligns world-space samples', () => {
    const small = { width: 19, height: 15, step: 1 };
    const a = recipeNoise(small, 10, settings, sampleRidgedNoise);
    expect(a.samples).toEqual(recipeNoise(small, 10, settings, sampleRidgedNoise).samples);
    expect(a.samples).not.toEqual(recipeNoise(small, 10, { ...settings, noiseSeed: 78 }, sampleRidgedNoise).samples);
    expect(a.samples[1]).toBe(recipeNoise(small, 9, settings, sampleRidgedNoise).samples[small.width + 2]);
    expect(a.samples.every(value => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
    expect(Math.max(...a.samples) - Math.min(...a.samples)).toBeGreaterThan(0.1);
  });

  it('protects the coast even when the guide branch adds height', () => {
    const layout = { width: 6, height: 2, step: 1 };
    const noise = { width: 3, height: 1, step: 2, origin: { x: 0, y: 0 },
      samples: Float32Array.of(1, 1, 0.5), displayMax: 1 };
    const clearance = Float32Array.of(0, 40, 30, 30, 40, 40, 40, 40, 30, 30, 40, 40);
    const guide = { width: 3, step: 2, origin: noise.origin, heights: Float32Array.of(90, 15, 20) };
    const surface = terrainOutput(settings, layout, clearance, noise, guide, 40);
    expect(surface?.heights).toEqual(Float32Array.of(0, 40, 20));
    expect(terrainOutput({ ...settings, noiseGuideMix: 100 }, layout, clearance, noise, guide, 40)?.heights)
      .toEqual(Float32Array.of(0, 15, 20));
    expect(terrainOutput({ ...settings, terrainRecipe: 0 }, layout, clearance, noise, guide, 40)).toBe(guide);
  });
});
