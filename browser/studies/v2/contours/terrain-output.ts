import type { ScalarPreview } from './base-shape';
import type { Surface } from './topography';
import type { RidgedNoiseSettings } from './ridged-noise';

type Layout = { width: number; height: number; step: number };
type NoiseSampler = typeof import('./ridged-noise').sampleRidgedNoise;
export type TerrainRecipe = RidgedNoiseSettings & Readonly<{
  terrainRecipe: number; noiseGuideMix: number; noiseCoastFade: number;
}>;

export function terrainOutput(
  recipe: TerrainRecipe, layout: Layout, clearance: Float32Array, noise: ScalarPreview | undefined,
  guide: Surface | undefined, peakHeight: number,
): Surface | undefined {
  if (!recipe.terrainRecipe || !noise) return guide;
  const { width, height, step, origin, samples } = noise;
  const heights = new Float32Array(samples.length);
  const factor = Math.round(step / layout.step);
  const mix = guide ? recipe.noiseGuideMix / 100 : 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if ((y + 1) * factor > layout.height || (x + 1) * factor > layout.width) continue;
    let room = Infinity;
    for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) {
      room = Math.min(room, clearance[(y * factor + dy) * layout.width + x * factor + dx]);
    }
    // In a coarse preview the whole block must clear the protected shore.
    if (room <= 8) continue;
    const t = Math.max(0, Math.min(1, (room - 8) / recipe.noiseCoastFade));
    const i = y * width + x;
    const fade = t * t * (3 - 2 * t);
    const existing = guide?.heights[i] ?? 0;
    const guidedFade = Math.max(0, Math.min(1, (room - 8) / 4));
    heights[i] = samples[i] * peakHeight * fade * (1 - mix) + existing * guidedFade * mix;
  }
  return { heights, width, step, origin };
}

export function recipeNoise(layout: Layout, worldOrigin: number, recipe: TerrainRecipe, sample: NoiseSampler): ScalarPreview {
  const { width, height, step } = layout;
  const samples = sample(width, height, step, { x: worldOrigin, y: worldOrigin }, recipe);
  return { width, height, step, samples, origin: { x: 0, y: 0 }, displayMax: 1 };
}
