import FastNoiseLite from 'fastnoise-lite';
import type { World } from '../core/contracts';
import type { IslandShoreField } from './island-shore-field';
import { DEFAULT_WATER_TRANSITION_SETTINGS, validateWaterTransitionSettings, type WaterTransitionSettings } from './island-water-transition-settings';

export const SHELF_NOISE_SEEDS = [0x17c4e3, 0x731a9b, 0x2d819f, 0x5ca81f, 0x39a71b] as const;
export const SHELF_FILTER_WEIGHTS = [1, 4, 6, 4, 1] as const;

const smooth = (a: number, b: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function noise(seed: number, scale: number): FastNoiseLite {
  const field = new FastNoiseLite(seed);
  field.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2S);
  field.SetFractalType(FastNoiseLite.FractalType.None);
  field.SetFrequency(1 / scale);
  return field;
}

/** One warped shelf field: its level set forms both the ocean edge and detached pieces. */
export function createIslandWaterTransition(
  world: World, shore: IslandShoreField,
  input: Readonly<WaterTransitionSettings> = DEFAULT_WATER_TRANSITION_SETTINGS,
) {
  const settings = validateWaterTransitionSettings(input);
  const seed = world.seed ^ settings.seed;
  const shelf = noise(seed ^ SHELF_NOISE_SEEDS[0], settings.shelfScale);
  const flowX = noise(seed ^ SHELF_NOISE_SEEDS[1], settings.warpScale);
  const flowY = noise(seed ^ SHELF_NOISE_SEEDS[2], settings.warpScale);
  const channels = noise(seed ^ SHELF_NOISE_SEEDS[3], settings.channelScale);
  const detail = noise(seed ^ SHELF_NOISE_SEEDS[4], settings.detailScale);
  const coverage = (x: number, y: number, coast: number) => {
    const u = x + flowX.GetNoise(x, y) * settings.warpStrength;
    const v = y + flowY.GetNoise(x, y) * settings.warpStrength;
    const reach = settings.reach + shelf.GetNoise(x, y) * settings.shelfVariation;
    const activity = smooth(-0.5, 0.45, shelf.GetNoise(x + 417, y - 931));
    const field = coast - reach
      + channels.GetNoise(u, v * settings.channelStretch) * (settings.channelStrength + activity * settings.channelVariation)
      + detail.GetNoise(u, v) * (settings.detailStrength + activity * settings.detailVariation);
    const softness = Math.max(0.001, settings.edgeSoftness);
    return smooth(-softness, softness, field);
  };
  const weights = SHELF_FILTER_WEIGHTS;
  return {
    sample(x: number, y: number, distance = shore.distance(x, y)): number {
      if (![x, y].every(Number.isFinite)) throw new RangeError('Water transition coordinates must be finite.');
      if (distance === Infinity) return 1;
      if (!Number.isFinite(distance)) throw new RangeError('Water transition requires a valid shore distance.');
      if (distance <= 16) return 0;
      if (distance >= 120) return 1;
      // Colour-only filtering removes grid creases without altering the optical shoreline.
      const radius = settings.coastSmoothing;
      const left = shore.distance(x - radius, y), right = shore.distance(x + radius, y);
      const top = shore.distance(x, y - radius), bottom = shore.distance(x, y + radius);
      const coast = distance * 0.25
        + (left + right + top + bottom) * 0.125
        + (shore.distance(x - radius, y - radius) + shore.distance(x + radius, y - radius)
          + shore.distance(x - radius, y + radius) + shore.distance(x + radius, y + radius)) * 0.0625;
      const gradientRadius = radius || 1;
      const dx = radius ? (right - left) / (radius * 2)
        : (shore.distance(x + gradientRadius, y) - shore.distance(x - gradientRadius, y)) / (gradientRadius * 2);
      const dy = radius ? (bottom - top) / (radius * 2)
        : (shore.distance(x, y + gradientRadius) - shore.distance(x, y - gradientRadius)) / (gradientRadius * 2);
      // Filter coverage, not just noise: this rounds pinches and tapered tips in the level set.
      let filtered = 0;
      for (let row = -2; row <= 2; row++) for (let column = -2; column <= 2; column++) {
        const ox = column * settings.contourSmoothing, oy = row * settings.contourSmoothing;
        const weight = weights[row + 2] * weights[column + 2];
        filtered += coverage(x + ox, y + oy, coast + dx * ox + dy * oy) * weight / 256;
      }
      const mask = filtered + (1 - filtered) * smooth(104, 120, distance);
      return (1 + (mask - 1) * smooth(0, 16, settings.reach)) * smooth(16, 28, distance);
    },
  };
}
