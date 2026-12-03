import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOUD_NOISE, readCloudEdgeBreakup, readCloudNoise, readCloudSeed,
  writeCloudNoise } from '../studies/v2/cloud-shapes/edge-breakup';

describe('cloud edge breakup', () => {
  it('starts on while keeping an explicit link to the original silhouette', () => {
    expect(readCloudEdgeBreakup(new URLSearchParams())).toBe(true);
    expect(readCloudEdgeBreakup(new URLSearchParams('cloudEdgeBreakup=1'))).toBe(true);
    expect(readCloudEdgeBreakup(new URLSearchParams('cloudEdgeBreakup=0'))).toBe(false);
  });

  it('rejects invalid and ambiguous breakup settings', () => {
    expect(() => readCloudEdgeBreakup(new URLSearchParams('cloudEdgeBreakup=yes'))).toThrow();
    expect(() => readCloudEdgeBreakup(new URLSearchParams('cloudEdgeBreakup=0&cloudEdgeBreakup=1'))).toThrow();
  });

  it('round-trips the noise controls and leaves the island and cloud seeds alone on reset', () => {
    const url = new URLSearchParams('seed=902479&cloudSeed=0');
    expect(readCloudNoise(url)).toEqual(DEFAULT_CLOUD_NOISE);
    const custom = { strength: 138, scale: 50, offshoots: 0 };
    writeCloudNoise(url, custom);
    expect(readCloudNoise(url)).toEqual(custom);
    writeCloudNoise(url, DEFAULT_CLOUD_NOISE);
    expect(url.toString()).toBe('seed=902479&cloudSeed=0');
    expect(readCloudSeed(url)).toBe(0);
    expect(readCloudSeed(new URLSearchParams())).toBeUndefined();
  });

  it('rejects invalid seeds and invalid or repeated noise values', () => {
    expect(() => readCloudSeed(new URLSearchParams('cloudSeed=251'))).toThrow();
    expect(() => readCloudNoise(new URLSearchParams('cloudNoiseScale=0'))).toThrow();
    expect(() => readCloudNoise(new URLSearchParams('cloudEdgeStrength=1.5'))).toThrow();
    expect(() => readCloudNoise(new URLSearchParams('cloudOffshoots=0&cloudOffshoots=100'))).toThrow();
  });
});
